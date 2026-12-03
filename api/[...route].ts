import { createClient } from "@supabase/supabase-js";
import { timingSafeEqual } from "crypto";

type ApiRequest = {
	method?: string;
	url?: string;
	body?: unknown;
	headers?: Record<string, string | string[] | undefined>;
};

type ApiResponse = {
	status: (code: number) => ApiResponse;
	json: (body: unknown) => void;
	send: (body: string) => void;
	setHeader: (name: string, value: string) => void;
	end: (body?: string) => void;
};

const initialDepts = [
	{ code: "001", name: "교장" },
	{ code: "002", name: "교감" },
	{ code: "003", name: "교무기획부" },
	{ code: "004", name: "교수학습지원부" },
	{ code: "005", name: "교육연구부" },
	{ code: "006", name: "생활안전교육부" },
	{ code: "007", name: "상담복지부" },
	{ code: "008", name: "과학정보교육부" },
	{ code: "009", name: "체육보건교육부" },
	{ code: "010", name: "진로진학부" },
	{ code: "011", name: "1학년부" },
	{ code: "012", name: "2학년부" },
	{ code: "013", name: "3학년부" },
	{ code: "014", name: "행정실" },
	{ code: "015", name: "공지사항" },
];

const sanitizeFileName = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, "_");

const parseDataUrl = (value: string) => {
	const trimmed = String(value || "").trim();
	if (!trimmed) {
		return null;
	}

	if (trimmed.startsWith("data:")) {
		const commaIndex = trimmed.indexOf(",");
		if (commaIndex === -1) {
			return null;
		}

		const meta = trimmed.slice(5, commaIndex);
		const payload = trimmed.slice(commaIndex + 1);
		if (!payload) {
			return null;
		}

		const isBase64 = /;base64/i.test(meta);
		const mimeType = (meta.split(";")[0] || "application/octet-stream").trim();

		if (isBase64) {
			return { mimeType, base64: payload };
		}

		return {
			mimeType,
			base64: Buffer.from(decodeURIComponent(payload), "utf8").toString("base64"),
		};
	}

	if (/^[A-Za-z0-9+/=\r\n]+$/.test(trimmed)) {
		return { mimeType: "application/octet-stream", base64: trimmed.replace(/\s+/g, "") };
	}

	return null;
};

const getEnv = (name: string) => {
	const value = process.env[name];
	if (!value) {
		throw new Error(`${name} must be set.`);
	}

	return value;
};

const getStorageBucket = () => process.env.SUPABASE_STORAGE_BUCKET || "attachments";
const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;
const MAX_ATTACHMENTS_PER_SCHEDULE = 3;

// 서버 전용 클라이언트 (Secret key: sb_secret_... / RLS 우회, 절대 브라우저에 노출 금지)
const getSupabase = () => {
	return createClient(getEnv("SUPABASE_URL"), getEnv("SUPABASE_SECRET_KEY"), {
		auth: { persistSession: false, autoRefreshToken: false },
	});
};

// 관리자 로그인(Supabase Auth)용 클라이언트 (Publishable key: sb_publishable_...)
const getSupabaseAuthClient = () => {
	return createClient(getEnv("SUPABASE_URL"), getEnv("SUPABASE_PUBLISHABLE_KEY"), {
		auth: { persistSession: false, autoRefreshToken: false },
	});
};

const getPublicUrl = (filePath: string) => {
	const { data } = getSupabase().storage.from(getStorageBucket()).getPublicUrl(filePath);
	return data.publicUrl;
};

// 브라우저 직접 업로드용 경로 생성/검증 (schedules/<date>/<dept_code>/<랜덤>.<ext>)
const buildScheduleUploadPath = (date: string, deptCode: string, fileName: string) => {
	const safeName = sanitizeFileName(fileName);
	const rawExt = safeName.includes(".") ? String(safeName.split(".").pop()) : "bin";
	const ext = rawExt.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10) || "bin";
	return `schedules/${date}/${deptCode}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
};

// 같은 부서 폴더의 파일만 허용 (공지사항처럼 다른 날짜의 기존 파일을 다시 저장하는 경우 포함)
const isValidScheduleUploadPath = (filePath: string, deptCode: string) =>
	/^[A-Za-z0-9_-]+$/.test(deptCode) &&
	new RegExp(`^schedules/\\d{4}-\\d{2}-\\d{2}/${deptCode}/[A-Za-z0-9._-]+$`).test(filePath) &&
	!filePath.includes("..");

// ── 방송사용신청 ─────────────────────────────────────────────
const BROADCAST_PERIODS = ["조회", "1교시", "2교시", "3교시", "4교시", "점심시간", "5교시", "6교시", "7교시", "종례"];
// 예전 교시 이름 (12/1 이전에 배포된 데스크톱 앱이 보내는 값) → 현재 이름
const LEGACY_BROADCAST_PERIODS: Record<string, string> = { 조회시간: "조회", 종례시간: "종례" };
const BROADCAST_LOCATIONS = ["1층 방송실", "소강당", "대강당", "운동장"];
const BROADCAST_PREP_ITEMS = ["마이크 1개", "마이크 2개", "PPT교육", "동영상 교육", "부스용 카메라", "빔프로젝터", "노트북", "리허설 여부"];
const BROADCAST_COLUMNS = "id, dept_code, dept_name, applicant, event_name, broadcast_date, period, location, prep_items, notes, request_date, is_completed, completed_at, created_at";

const normalizeBroadcastInput = (body: any): { data?: Record<string, string | null>; error?: string } => {
	const s = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);
	const data = {
		dept_code: s(body?.dept_code, 20),
		dept_name: s(body?.dept_name, 50),
		applicant: s(body?.applicant, 50),
		event_name: s(body?.event_name, 1000),
		broadcast_date: s(body?.broadcast_date, 10),
		period: s(body?.period, 100),
		location: s(body?.location, 200),
		notes: s(body?.notes, 2000),
		request_date: s(body?.request_date, 10),
	};
	// 부서는 선택 항목 (방송 신청서에서 부서 선택을 없앰)
	if (!data.applicant || !data.event_name) {
		return { error: "필수 항목을 모두 입력해 주세요." };
	}
	if (!/^\d{4}-\d{2}-\d{2}$/.test(data.broadcast_date)) return { error: "방송일자를 선택해 주세요." };
	// 교시는 여러 개 선택 가능: "조회, 1교시" 형식으로 저장 (교시 순서로 정렬)
	const periods = data.period.split(",").map((p) => p.trim()).filter(Boolean)
		.map((p) => LEGACY_BROADCAST_PERIODS[p] || p);
	if (periods.length === 0 || periods.some((p) => !BROADCAST_PERIODS.includes(p))) return { error: "교시를 선택해 주세요." };
	data.period = BROADCAST_PERIODS.filter((p) => periods.includes(p)).join(", ");
	if (!BROADCAST_LOCATIONS.includes(data.location) && !/^기타(: .+)?$/s.test(data.location)) {
		return { error: "장소를 선택해 주세요." };
	}
	if (data.request_date && !/^\d{4}-\d{2}-\d{2}$/.test(data.request_date)) return { error: "신청일자를 확인해 주세요." };
	// 방송준비 필요사항 체크: "전체" 또는 항목들을 쉼표로 연결 (빈 값 = 선택 없음)
	const rawPrep: string[] = Array.isArray(body?.prep_items) ? body.prep_items.map((x: unknown) => String(x)) : [];
	if (rawPrep.some((x) => x !== "전체" && !BROADCAST_PREP_ITEMS.includes(x))) return { error: "방송준비 필요사항을 확인해 주세요." };
	if (rawPrep.includes("마이크 1개") && rawPrep.includes("마이크 2개")) return { error: "마이크는 1개 또는 2개 중 하나만 선택해 주세요." };
	const prep_items = rawPrep.includes("전체") ? "전체" : BROADCAST_PREP_ITEMS.filter((x) => rawPrep.includes(x)).join(",");
	// 예전 데스크톱 앱은 prep_items를 보내지 않는다 → 수정 시 기존 값을 지우지 않도록 아예 빼고 저장
	if (body?.prep_items === undefined) return { data: { ...data, request_date: data.request_date || null } };
	return { data: { ...data, prep_items, request_date: data.request_date || null } };
};

// ── 가정통신문 ─────────────────────────────────────────────
const LETTER_COLUMNS = "id, school_year, letter_no, issue_date, title, print_grades, has_survey, publisher, is_completed, completed_at, created_at";
const LETTER_PRINT_GRADES = ["1학년", "2학년", "3학년"];

const normalizeLetterInput = (body: any): { data?: Record<string, any>; error?: string } => {
	const issue_date = String(body?.issue_date ?? "").trim().slice(0, 10);
	const title = String(body?.title ?? "").trim().slice(0, 300);
	const publisher = String(body?.publisher ?? "").trim().slice(0, 50);
	if (!/^\d{4}-\d{2}-\d{2}$/.test(issue_date)) return { error: "발행일을 선택해 주세요." };
	if (!title) return { error: "제목을 입력해 주세요." };
	if (typeof body?.has_survey !== "boolean") return { error: "설문 유/무를 선택해 주세요." };
	if (!publisher) return { error: "발행인을 입력해 주세요." };
	// 종이 인쇄 필요 학년: "전학년" 이거나 1~3학년 중 복수 선택 (없으면 빈 값) + 기타
	let rawGrades: string[] = Array.isArray(body?.print_grades) ? body.print_grades.map((g: unknown) => String(g)) : [];
	// 예전 데스크톱 앱은 저장된 "기타: 내용"을 학년 목록에 그대로 넣어 보낸다 → 기타 내용으로 옮김
	const legacyOtherIdx = rawGrades.findIndex((g) => g.startsWith("기타:"));
	const legacyOther = legacyOtherIdx === -1 ? null : rawGrades.slice(legacyOtherIdx).join(",").replace(/^기타:\s*/, "");
	if (legacyOtherIdx !== -1) rawGrades = rawGrades.slice(0, legacyOtherIdx);
	if (rawGrades.some((g) => g !== "전학년" && !LETTER_PRINT_GRADES.includes(g))) return { error: "종이 인쇄 학년을 확인해 주세요." };
	const gradesPart = rawGrades.includes("전학년") ? "전학년" : LETTER_PRINT_GRADES.filter((g) => rawGrades.includes(g)).join(",");
	// 종이인쇄 기타: null/미전송 = 미체크, 문자열 = 체크 (내용 필수, 줄바꿈 제거, 100자). 저장 시 맨 뒤에 "기타: 내용"
	const rawOther = body?.print_other ?? legacyOther;
	const printOther = rawOther === null || rawOther === undefined ? null : String(rawOther).replace(/\s+/g, " ").trim().slice(0, 100);
	if (printOther !== null && !printOther) return { error: "종이인쇄 기타 내용을 입력해 주세요." };
	const print_grades = printOther !== null ? [gradesPart, `기타: ${printOther}`].filter(Boolean).join(",") : gradesPart;
	// 학년도 = 발행일의 연도
	return { data: { issue_date, title, print_grades, publisher, has_survey: body.has_survey, school_year: Number(issue_date.slice(0, 4)) } };
};

/** 학년도별 넘버링 시작번호 (관리자 설정, 없으면 1) */
const letterStartKey = (year: number) => `letter_start_no_${year}`;
const getLetterStartNo = async (supabase: any, year: number): Promise<number> => {
	const { data, error } = await supabase.from("admin_settings").select("setting_value").eq("setting_key", letterStartKey(year)).maybeSingle();
	if (error) throw error;
	const n = Number(data?.setting_value);
	return Number.isInteger(n) && n > 0 ? n : 1;
};

/** 해당 학년도의 다음 번호 = max(마지막 번호 + 1, 시작번호) */
const getNextLetterNo = async (supabase: any, year: number): Promise<number> => {
	const { data, error } = await supabase
		.from("home_letters")
		.select("letter_no")
		.eq("school_year", year)
		.order("letter_no", { ascending: false })
		.limit(1);
	if (error) throw error;
	const last = Number(data?.[0]?.letter_no || 0);
	const start = await getLetterStartNo(supabase, year);
	return Math.max(last + 1, start);
};

/** 등록/수정. 번호는 서버에서 부여 (동시 등록 시 중복되면 다시 시도) */
const saveLetter = async (supabase: any, body: any): Promise<{ status: number; body: any }> => {
	const { data, error: validationError } = normalizeLetterInput(body);
	if (!data) return { status: 400, body: { error: validationError } };

	const id = Number(body?.id);
	let keepNumber = false;
	if (Number.isInteger(id) && id > 0) {
		const { data: existing, error } = await supabase.from("home_letters").select("school_year").eq("id", id).maybeSingle();
		if (error) return { status: 500, body: { error: error.message } };
		if (!existing) return { status: 404, body: { error: "해당 가정통신문을 찾을 수 없습니다." } };
		keepNumber = Number(existing.school_year) === data.school_year; // 같은 학년도면 번호 유지
		if (keepNumber) {
			const { error: updateError } = await supabase.from("home_letters").update(data).eq("id", id);
			if (updateError) return { status: 500, body: { error: updateError.message } };
			return { status: 200, body: { success: true } };
		}
	}

	for (let attempt = 0; attempt < 5; attempt += 1) {
		const letter_no = await getNextLetterNo(supabase, data.school_year);
		const payload = { ...data, letter_no };
		const { error } = Number.isInteger(id) && id > 0
			? await supabase.from("home_letters").update(payload).eq("id", id)
			: await supabase.from("home_letters").insert(payload);
		if (!error) return { status: 200, body: { success: true, letter_no } };
		if (error.code !== "23505") return { status: 500, body: { error: error.message } }; // 23505 = 번호 중복
	}
	return { status: 409, body: { error: "번호 부여 중 충돌이 발생했습니다. 다시 시도해 주세요." } };
};

type StoredScheduleRow = {
	file_name?: string | null;
	file_path?: string | null;
	file_data?: string | null;
};

type ScheduleAttachment = {
	file_name: string;
	file_data: string;
	file_path: string | null;
};

const parseStoredStringArray = (value: unknown): string[] => {
	if (typeof value !== "string") return [];
	const trimmed = value.trim();
	if (!trimmed) return [];

	if (trimmed.startsWith("[")) {
		try {
			const parsed = JSON.parse(trimmed);
			if (Array.isArray(parsed)) {
				return parsed
					.map((item) => (typeof item === "string" ? item.trim() : ""))
					.filter((item) => !!item);
			}
		} catch {
			// Fallback to legacy single-string mode.
		}
	}

	return [trimmed];
};

const serializeStoredStringArray = (items: string[]): string | null => {
	if (items.length === 0) return null;
	return items.length === 1 ? items[0] : JSON.stringify(items);
};

const getRowAttachments = (row?: StoredScheduleRow | null): ScheduleAttachment[] => {
	if (!row) return [];

	const names = parseStoredStringArray(row.file_name);
	const paths = parseStoredStringArray(row.file_path);
	const dataItems = parseStoredStringArray(row.file_data);
	const maxLen = Math.max(names.length, paths.length, dataItems.length);

	const attachments: ScheduleAttachment[] = [];
	for (let i = 0; i < maxLen; i += 1) {
		const fileName = names[i] || "";
		const filePath = paths[i] || null;
		const fallbackData = dataItems[i] || "";
		const fileData = filePath ? getPublicUrl(filePath) : fallbackData;
		if (!fileName || !fileData) continue;
		attachments.push({ file_name: fileName, file_path: filePath, file_data: fileData });
	}

	return attachments.slice(0, MAX_ATTACHMENTS_PER_SCHEDULE);
};

const safeEqual = (a: string, b: string): boolean => {
	try {
		const maxLen = Math.max(a.length, b.length, 1);
		const bufA = Buffer.alloc(maxLen, 0);
		const bufB = Buffer.alloc(maxLen, 0);
		Buffer.from(a).copy(bufA);
		Buffer.from(b).copy(bufB);
		return timingSafeEqual(bufA, bufB) && a.length === b.length;
	} catch {
		return false;
	}
};

const getAdminTokenFromRequest = (req: ApiRequest): string | null => {
	const raw = req.headers?.["authorization"] ?? req.headers?.["Authorization"] ?? "";
	const value = Array.isArray(raw) ? (raw[0] ?? "") : raw;
	if (typeof value === "string" && value.startsWith("Bearer ")) {
		return value.slice(7).trim();
	}
	return null;
};

// Supabase Auth 액세스 토큰 검증 (Authentication > Users 에 등록된 사용자만 통과)
const isAdminRequest = async (req: ApiRequest): Promise<boolean> => {
	const token = getAdminTokenFromRequest(req);
	if (!token) return false;
	try {
		const { data, error } = await getSupabase().auth.getUser(token);
		return !error && Boolean(data?.user);
	} catch {
		return false;
	}
};

const ensureDefaultDepartments = async () => {
	const supabase = getSupabase();
	const { count, error } = await supabase
		.from("departments")
		.select("code", { count: "exact", head: true });

	if (error) {
		throw error;
	}

	if ((count || 0) === 0) {
		const { error: insertError } = await supabase.from("departments").insert(initialDepts as never);
		if (insertError) {
			throw insertError;
		}
	}
};

const parseDateOnly = (value: string) => {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
		return null;
	}

	const date = new Date(`${value}T00:00:00`);
	if (Number.isNaN(date.getTime())) {
		return null;
	}

	return date;
};

const formatDate = (date: Date) => {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, "0");
	const d = String(date.getDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
};

const bulkDeleteAttachmentsByToday = async (today: string) => {
	const baseDate = parseDateOnly(today);
	if (!baseDate) {
		throw new Error("Invalid today format. Expected YYYY-MM-DD");
	}

	const cutoff = new Date(baseDate);
	cutoff.setDate(cutoff.getDate() - 7);
	const cutoffDate = formatDate(cutoff);

	const supabase = getSupabase();
	const { data: rowsData, error: selectError } = await supabase
		.from("schedules")
		.select("id, file_path")
		.not("file_path", "is", null)
		.lte("date", cutoffDate);

	if (selectError) {
		throw selectError;
	}

	const rows = (rowsData || []) as Array<{ id: number; file_path: string | null }>;
	const filePaths = rows.flatMap((row) => parseStoredStringArray(row.file_path));

	if (filePaths.length > 0) {
		const { error: storageError } = await supabase.storage
			.from(getStorageBucket())
			.remove(filePaths);
		if (storageError) {
			throw storageError;
		}
	}

	if (rows.length > 0) {
		const ids = rows.map((row) => row.id);
		const { error: updateError } = await supabase
			.from("schedules")
			.update({
				file_name: null,
				file_path: null,
				file_data: null,
				updated_at: new Date().toISOString(),
			} as never)
			.in("id", ids);

		if (updateError) {
			throw updateError;
		}
	}

	return { cleanedCount: rows.length, cutoffDate };
};

const parseBody = (body: unknown) => {
	if (typeof body === "string") {
		try {
			return JSON.parse(body);
		} catch {
			throw new Error("Invalid JSON body");
		}
	}

	if (body && typeof body === "object") {
		return body as Record<string, any>;
	}

	return {} as Record<string, any>;
};

// ── 가정통신문 완료처리 암호 (숫자 3자리, 완료/완료취소 때마다 검증) ──
// Vercel 함수는 이 파일 하나로 번들되도록 외부 상대경로 import 없이 유지 (letterCompletion.ts와 동일 로직)
const LETTER_COMPLETION_PASSWORD_KEY = "letter_completion_password";
const isCompletionPassword = (value: unknown): value is string =>
	typeof value === "string" && /^[0-9]{3}$/.test(value);

const saveCompletionPassword = async (supabase: ReturnType<typeof getSupabase>, password: unknown) => {
	if (!isCompletionPassword(password)) return { status: 400, body: { error: "암호는 숫자 3자리로 입력해 주세요." } };
	const { error } = await supabase.from("admin_settings").upsert(
		{ setting_key: LETTER_COMPLETION_PASSWORD_KEY, setting_value: password, updated_at: new Date().toISOString() } as never,
		{ onConflict: "setting_key" },
	);
	if (error) throw error;
	return { status: 200, body: { success: true } };
};

const completeLetter = async (supabase: ReturnType<typeof getSupabase>, id: number, completed: unknown, password: unknown) => {
	if (!Number.isSafeInteger(id) || id <= 0 || typeof completed !== "boolean") {
		return { status: 400, body: { error: "완료처리 요청을 확인해 주세요." } };
	}
	const { data, error } = await supabase
		.from("admin_settings")
		.select("setting_value")
		.eq("setting_key", LETTER_COMPLETION_PASSWORD_KEY)
		.maybeSingle();
	if (error) throw error;
	const stored = (data as { setting_value?: unknown } | null)?.setting_value;
	if (!isCompletionPassword(stored)) {
		return { status: 403, body: { error: "관리자가 가정통신문 완료처리 암호를 먼저 설정해야 합니다." } };
	}
	if (!isCompletionPassword(password) || !timingSafeEqual(Buffer.from(password), Buffer.from(stored))) {
		return { status: 403, body: { error: "암호가 올바르지 않습니다." } };
	}
	const { data: updated, error: updateError } = await supabase
		.from("home_letters")
		.update({ is_completed: completed, completed_at: completed ? new Date().toISOString() : null } as never)
		.eq("id", id)
		.select("id")
		.maybeSingle();
	if (updateError) throw updateError;
	if (!updated) return { status: 404, body: { error: "해당 가정통신문을 찾을 수 없습니다." } };
	return { status: 200, body: { success: true } };
};

// ── 관리자: 기간별 데이터 조회/삭제 (수리신청·방송사용신청·가정통신문, 완료 여부 무관) ──
const RANGE_TARGETS: Record<string, { table: string; dateColumn: string; columns: string }> = {
	repairs: { table: "repairs", dateColumn: "date", columns: "id, date, content, location, applicant, is_completed" },
	broadcasts: { table: "broadcasts", dateColumn: "broadcast_date", columns: "id, broadcast_date, period, dept_name, applicant, event_name, is_completed" },
	letters: { table: "home_letters", dateColumn: "issue_date", columns: "id, issue_date, school_year, letter_no, title, publisher, is_completed" },
	schedules: { table: "schedules", dateColumn: "date", columns: "id, date, dept_code, dept_name, content, file_name" },
};

/** Storage 첨부파일 일괄 제거 (100개씩). 실패 시 오류 메시지 반환 */
const removeStorageFiles = async (paths: string[]): Promise<string | null> => {
	const unique = Array.from(new Set(paths.filter(Boolean)));
	for (let i = 0; i < unique.length; i += 100) {
		const { error } = await getSupabase().storage.from(getStorageBucket()).remove(unique.slice(i, i + 100));
		if (error) return error.message;
	}
	return null;
};

const parseRangeInput = (input: { type?: unknown; start?: unknown; end?: unknown }) => {
	const target = RANGE_TARGETS[String(input?.type || "")];
	const start = String(input?.start || "").trim();
	const end = String(input?.end || "").trim();
	if (!target) return { error: "삭제 대상을 확인해 주세요." };
	if (!parseDateOnly(start) || !parseDateOnly(end)) return { error: "기간을 YYYY-MM-DD 형식으로 선택해 주세요." };
	if (start > end) return { error: "시작일은 종료일보다 늦을 수 없습니다." };
	return { target, start, end };
};

const json = (res: ApiResponse, statusCode: number, body: unknown) => {
	res.status(statusCode).json(body);
};

export default async function handler(req: ApiRequest, res: ApiResponse) {
	try {
		const method = req.method || "GET";
		const rawUrl = req.url || "/";
		const url = new URL(rawUrl.startsWith("http") ? rawUrl : `https://ogeumnest.vercel.app${rawUrl}`);
		// Normalise: always have /api/ prefix regardless of how Vercel passes the URL
		const prefixedPath = url.pathname.startsWith("/api/") ? url.pathname : `/api${url.pathname}`;
		const pathname = (prefixedPath.replace(/\/+$/, "") || "/api") as string;
		const supabase = getSupabase();

		if (pathname === "/api/departments" && method === "GET") {
			await ensureDefaultDepartments();
			const { data, error } = await supabase
				.from("departments")
				.select("code, name")
				.order("code", { ascending: true });

			if (error) {
				return json(res, 500, { error: error.message });
			}

			return json(res, 200, data || []);
		}

		if (pathname === "/api/departments" && method === "POST") {
			if (!(await isAdminRequest(req))) {
				return json(res, 403, { error: "Unauthorized" });
			}
			const body = parseBody(req.body);
			const departments = Array.isArray(body.departments) ? body.departments : null;

			if (!departments) {
				return json(res, 400, { error: "Invalid data" });
			}

			const sanitized = departments
				.map((dept: { code: string; name: string }) => ({
					code: String(dept.code || "").trim(),
					name: String(dept.name || "").trim(),
				}))
				.filter((dept: { code: string; name: string }) => dept.code && dept.name);

			const { error: deleteError } = await supabase.from("departments").delete().neq("code", "");
			if (deleteError) {
				return json(res, 500, { error: deleteError.message });
			}

			if (sanitized.length > 0) {
				const { error: insertError } = await supabase.from("departments").insert(sanitized as never);
				if (insertError) {
					return json(res, 500, { error: insertError.message });
				}
			}

			return json(res, 200, { success: true });
		}

		if (pathname === "/api/attachments/bulk-delete" && method === "POST") {
			if (!(await isAdminRequest(req))) {
				return json(res, 403, { error: "Unauthorized" });
			}
			const body = parseBody(req.body);
			const { today } = body;

			if (typeof today !== "string") {
				return json(res, 400, { error: "today must be a string in YYYY-MM-DD format" });
			}

			const result = await bulkDeleteAttachmentsByToday(today);
			return json(res, 200, { success: true, ...result });
		}

		if (pathname === "/api/admin/range-data" && method === "GET") {
			if (!(await isAdminRequest(req))) return json(res, 403, { error: "Unauthorized" });
			const { target, start, end, error: inputError } = parseRangeInput({
				type: url.searchParams.get("type"),
				start: url.searchParams.get("start"),
				end: url.searchParams.get("end"),
			});
			if (!target) return json(res, 400, { error: inputError });
			const { data, error } = await supabase
				.from(target.table)
				.select(target.columns)
				.gte(target.dateColumn, start)
				.lte(target.dateColumn, end)
				.order(target.dateColumn, { ascending: true })
				.order("id", { ascending: true });
			if (error) return json(res, 500, { error: error.message });
			return json(res, 200, data || []);
		}

		if (pathname === "/api/admin/range-delete" && method === "POST") {
			if (!(await isAdminRequest(req))) return json(res, 403, { error: "Unauthorized" });
			const { target, start, end, error: inputError } = parseRangeInput(parseBody(req.body));
			if (!target) return json(res, 400, { error: inputError });
			const isSchedules = target.table === "schedules";
			const { data, error } = await supabase
				.from(target.table)
				.delete()
				.gte(target.dateColumn, start)
				.lte(target.dateColumn, end)
				.select(isSchedules ? "id, file_path" : "id");
			if (error) return json(res, 500, { error: error.message });
			const rows = (data || []) as unknown as Array<{ id: number; file_path?: string | null }>;
			// 일정: 삭제된 행의 첨부파일도 Storage에서 제거 (실패해도 행 삭제는 완료된 상태)
			const fileError = isSchedules ? await removeStorageFiles(rows.flatMap((row) => parseStoredStringArray(row.file_path))) : null;
			return json(res, 200, { success: true, deletedCount: rows.length, ...(fileError ? { fileError } : {}) });
		}

		// Admin login — Supabase Auth(Authentication > Users)의 이메일/비밀번호로 인증
		if (pathname === "/api/admin/login" && method === "POST") {
			const body = parseBody(req.body);
			const email = String(body.email ?? body.id ?? "").trim();
			const password = String(body.password ?? "");
			if (!email || !password) {
				return json(res, 400, { error: "이메일과 비밀번호를 입력해 주세요." });
			}
			const { data, error } = await getSupabaseAuthClient().auth.signInWithPassword({ email, password });
			if (error || !data.session) {
				return json(res, 401, { error: "인증 실패" });
			}
			return json(res, 200, {
				token: data.session.access_token,
				expiresAt: data.session.expires_at ?? null,
				email: data.user?.email ?? email,
			});
		}

		// Entry password: check if required — returns bool only, never the password itself
		if (pathname === "/api/entry-password/required" && method === "GET") {
			const { data, error } = await supabase
				.from("admin_settings")
				.select("setting_value, updated_at")
				.eq("setting_key", "entry_password")
				.maybeSingle();
			if (error) return json(res, 500, { error: error.message });
			return json(res, 200, {
				required: !!(data?.setting_value?.trim()),
				passwordUpdatedAt: data?.updated_at || null,
			});
		}

		// Entry password: server-side verify — returns {valid: bool}, never the password
		if (pathname === "/api/entry-password/verify" && method === "POST") {
			const body = parseBody(req.body);
			const { data, error } = await supabase
				.from("admin_settings")
				.select("setting_value, updated_at")
				.eq("setting_key", "entry_password")
				.maybeSingle();
			if (error) return json(res, 500, { error: error.message });
			const stored = data?.setting_value ?? "";
			if (!stored.trim()) {
				return json(res, 200, { valid: true, passwordUpdatedAt: data?.updated_at || null });
			}
			return json(res, 200, {
				valid: safeEqual(String(body.password ?? ""), stored),
				passwordUpdatedAt: data?.updated_at || null,
			});
		}

		if (pathname === "/api/repairs" && method === "GET") {
			const { data, error } = await supabase
				.from("repairs")
				.select("id, date, content, location, applicant, is_completed, repairer_note, created_at")
				.order("date", { ascending: false })
				.order("id", { ascending: false });

			if (error) {
				return json(res, 500, { error: error.message });
			}

			const normalized = (data || []).map((row: any) => ({
				...row,
				is_completed: !!row.is_completed,
			}));

			return json(res, 200, normalized);
		}

		if (pathname === "/api/repairs" && method === "POST") {
			const body = parseBody(req.body);
			const { id, date, content, location, applicant, repairer_note } = body;

			if (!date || !content || !location || !applicant) {
				return json(res, 400, { error: "Missing required fields" });
			}

			if (id) {
				const { error } = await supabase
					.from("repairs")
					.update({
						date,
						content,
						location,
						applicant,
						repairer_note: typeof repairer_note === "string" ? repairer_note : "",
					} as never)
					.eq("id", id);

				if (error) {
					return json(res, 500, { error: error.message });
				}

				return json(res, 200, { success: true });
			}

			const { error } = await supabase.from("repairs").insert({
				date,
				content,
				location,
				applicant,
				is_completed: false,
				repairer_note: typeof repairer_note === "string" ? repairer_note : "",
			} as never);

			if (error) {
				return json(res, 500, { error: error.message });
			}

			return json(res, 200, { success: true });
		}

		const repairToggleMatch = pathname.match(/^\/api\/repairs\/([^/]+)\/toggle$/);
		if (repairToggleMatch && method === "PATCH") {
			const body = parseBody(req.body);
			const { error } = await supabase
				.from("repairs")
				.update({ is_completed: !!body.is_completed } as never)
				.eq("id", repairToggleMatch[1]);

			if (error) {
				return json(res, 500, { error: error.message });
			}

			return json(res, 200, { success: true });
		}

		const repairerUpdateMatch = pathname.match(/^\/api\/repairs\/([^/]+)\/repairer$/);
		if (repairerUpdateMatch && method === "PATCH") {
			const body = parseBody(req.body);
			const repairerNote = typeof body.repairer_note === "string" ? body.repairer_note : "";
			const { error } = await supabase
				.from("repairs")
				.update({ repairer_note: repairerNote } as never)
				.eq("id", repairerUpdateMatch[1]);

			if (error) {
				return json(res, 500, { error: error.message });
			}

			return json(res, 200, { success: true });
		}

		const repairDeleteMatch = pathname.match(/^\/api\/repairs\/([^/]+)$/);
		if (repairDeleteMatch && method === "DELETE") {
			const { error } = await supabase.from("repairs").delete().eq("id", repairDeleteMatch[1]);

			if (error) {
				return json(res, 500, { error: error.message });
			}

			return json(res, 200, { success: true });
		}

		// 방송사용신청
		if (pathname === "/api/broadcasts" && method === "GET") {
			const start = String(url.searchParams.get("start") || "").trim();
			const end = String(url.searchParams.get("end") || "").trim();
			let query = supabase.from("broadcasts").select(BROADCAST_COLUMNS);
			if (/^\d{4}-\d{2}-\d{2}$/.test(start)) query = query.gte("broadcast_date", start);
			if (/^\d{4}-\d{2}-\d{2}$/.test(end)) query = query.lte("broadcast_date", end);
			const { data, error } = await query
				.order("broadcast_date", { ascending: false })
				.order("id", { ascending: false });
			if (error) return json(res, 500, { error: error.message });
			return json(res, 200, data || []);
		}

		if (pathname === "/api/broadcasts" && method === "POST") {
			const body = parseBody(req.body);
			const { data, error: validationError } = normalizeBroadcastInput(body);
			if (!data) return json(res, 400, { error: validationError });
			const id = Number(body?.id);
			const { error } = Number.isInteger(id) && id > 0
				? await supabase.from("broadcasts").update(data as never).eq("id", id)
				: await supabase.from("broadcasts").insert(data as never);
			if (error) return json(res, 500, { error: error.message });
			return json(res, 200, { success: true });
		}

		// 방송완료 / 완료 취소
		const broadcastCompleteMatch = pathname.match(/^\/api\/broadcasts\/(\d+)\/complete$/);
		if (broadcastCompleteMatch && method === "PATCH") {
			const body = parseBody(req.body);
			const completed = body?.completed !== false;
			const { error } = await supabase
				.from("broadcasts")
				.update({ is_completed: completed, completed_at: completed ? new Date().toISOString() : null } as never)
				.eq("id", Number(broadcastCompleteMatch[1]));
			if (error) return json(res, 500, { error: error.message });
			return json(res, 200, { success: true });
		}

		const broadcastDeleteMatch = pathname.match(/^\/api\/broadcasts\/([^/]+)$/);
		if (broadcastDeleteMatch && method === "DELETE") {
			const id = Number(broadcastDeleteMatch[1]);
			if (!Number.isInteger(id) || id <= 0) return json(res, 400, { error: "Invalid id" });
			const { error } = await supabase.from("broadcasts").delete().eq("id", id);
			if (error) return json(res, 500, { error: error.message });
			return json(res, 200, { success: true });
		}

		// 가정통신문
		if (pathname === "/api/letters" && method === "GET") {
			const { data, error } = await supabase
				.from("home_letters")
				.select(LETTER_COLUMNS)
				.order("school_year", { ascending: false })
				.order("letter_no", { ascending: true });
			if (error) return json(res, 500, { error: error.message });
			return json(res, 200, data || []);
		}

		// 다음 번호 미리보기 (등록 창, 관리자 화면)
		if (pathname === "/api/letters/next-no" && method === "GET") {
			const year = Number(url.searchParams.get("year"));
			if (!Number.isInteger(year) || year < 2000 || year > 2100) return json(res, 400, { error: "Invalid year" });
			const [next_no, start_no] = await Promise.all([getNextLetterNo(supabase, year), getLetterStartNo(supabase, year)]);
			return json(res, 200, { year, next_no, start_no });
		}

		// 관리자: 가정통신문 완료처리 암호 저장 / 완료처리 암호 기능 지원 여부
		if (pathname === "/api/admin-settings/letter-completion-password" && method === "POST") {
			if (!(await isAdminRequest(req))) return json(res, 403, { error: "Unauthorized" });
			const result = await saveCompletionPassword(supabase, parseBody(req.body)?.password);
			return json(res, result.status, result.body);
		}

		if (pathname === "/api/letters/completion-password/status" && method === "GET") {
			return json(res, 200, { passwordProtectedCompletion: true });
		}

		// 관리자: 학년도별 넘버링 시작번호 저장
		if (pathname === "/api/admin-settings/letter-start" && method === "POST") {
			if (!(await isAdminRequest(req))) return json(res, 403, { error: "Unauthorized" });
			const body = parseBody(req.body);
			const year = Number(body?.year);
			const startNo = Number(body?.start_no);
			if (!Number.isInteger(year) || year < 2000 || year > 2100) return json(res, 400, { error: "학년도를 확인해 주세요." });
			if (!Number.isInteger(startNo) || startNo < 1 || startNo > 999) return json(res, 400, { error: "시작번호는 1~999 사이의 숫자여야 합니다." });
			const { error } = await supabase
				.from("admin_settings")
				.upsert({ setting_key: letterStartKey(year), setting_value: String(startNo), updated_at: new Date().toISOString() } as never, { onConflict: "setting_key" });
			if (error) return json(res, 500, { error: error.message });
			return json(res, 200, { success: true });
		}

		if (pathname === "/api/letters" && method === "POST") {
			const result = await saveLetter(supabase, parseBody(req.body));
			return json(res, result.status, result.body);
		}

		// 완료처리 / 완료 취소
		const letterCompleteMatch = pathname.match(/^\/api\/letters\/(\d+)\/complete$/);
		if (letterCompleteMatch && method === "PATCH") {
			const body = parseBody(req.body);
			const result = await completeLetter(supabase, Number(letterCompleteMatch[1]), body?.completed, body?.password);
			return json(res, result.status, result.body);
		}

		const letterDeleteMatch = pathname.match(/^\/api\/letters\/([^/]+)$/);
		if (letterDeleteMatch && method === "DELETE") {
			const id = Number(letterDeleteMatch[1]);
			if (!Number.isInteger(id) || id <= 0) return json(res, 400, { error: "Invalid id" });
			const { error } = await supabase.from("home_letters").delete().eq("id", id);
			if (error) return json(res, 500, { error: error.message });
			return json(res, 200, { success: true });
		}

		const scheduleGetMatch = pathname.match(/^\/api\/schedules\/([^/]+)$/);
		if (scheduleGetMatch && scheduleGetMatch[1] !== "notice" && method === "GET") {
			const { data, error } = await supabase
				.from("schedules")
				.select("id, date, dept_code, dept_name, content, file_name, file_path, file_data, updated_at")
				.eq("date", scheduleGetMatch[1])
				.order("dept_code", { ascending: true });

			if (error) {
				return json(res, 500, { error: error.message });
			}

			const mapped = (data || []).map((row: any) => {
				const attachments = getRowAttachments(row as StoredScheduleRow);
				return {
					...row,
					attachments,
					file_name: attachments[0]?.file_name || null,
					file_path: attachments[0]?.file_path || null,
					file_data: attachments[0]?.file_data || null,
				};
			});

			return json(res, 200, mapped);
		}

		if (pathname === "/api/schedules" && method === "GET") {
			const start = String(url.searchParams.get("start") || "").trim();
			const end = String(url.searchParams.get("end") || "").trim();

			if (!start || !end) {
				return json(res, 400, { error: "start and end query params are required (YYYY-MM-DD)" });
			}

			const startDate = parseDateOnly(start);
			const endDate = parseDateOnly(end);
			if (!startDate || !endDate) {
				return json(res, 400, { error: "Invalid date format. Use YYYY-MM-DD" });
			}

			if (start > end) {
				return json(res, 400, { error: "start date must be less than or equal to end date" });
			}

			const { data, error } = await supabase
				.from("schedules")
				.select("id, date, dept_code, dept_name, content, file_name, file_path, file_data, updated_at")
				.gte("date", start)
				.lte("date", end)
				.order("date", { ascending: true })
				.order("dept_code", { ascending: true });

			if (error) {
				return json(res, 500, { error: error.message });
			}

			const mapped = (data || []).map((row: any) => {
				const attachments = getRowAttachments(row as StoredScheduleRow);
				return {
					...row,
					attachments,
					file_name: attachments[0]?.file_name || null,
					file_path: attachments[0]?.file_path || null,
					file_data: attachments[0]?.file_data || null,
				};
			});

			return json(res, 200, mapped);
		}

		if (pathname === "/api/schedules/notice" && method === "GET") {
			const { data, error } = await supabase
				.from("schedules")
				.select("id, date, dept_code, dept_name, content, file_name, file_path, file_data, updated_at")
				.eq("dept_code", "015")
				.order("updated_at", { ascending: false })
				.order("id", { ascending: false })
				.limit(1)
				.maybeSingle();

			if (error) {
				return json(res, 500, { error: error.message });
			}

			if (!data) {
				return json(res, 200, null);
			}

			const attachments = getRowAttachments(data as StoredScheduleRow);
			return json(res, 200, {
				...data,
				attachments,
				file_name: attachments[0]?.file_name || null,
				file_path: attachments[0]?.file_path || null,
				file_data: attachments[0]?.file_data || null,
			});
		}

		// 첨부파일 직접 업로드용 서명 URL 발급 (Vercel 요청 크기 제한 4.5MB 우회)
		if (pathname === "/api/schedules/upload-url" && method === "POST") {
			const body = parseBody(req.body);
			const { date, dept_code, file_name, file_size } = body;
			if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) || !/^[A-Za-z0-9_-]+$/.test(String(dept_code || "")) || !file_name) {
				return json(res, 400, { error: "Missing or invalid fields" });
			}
			if (typeof file_size !== "number" || file_size <= 0 || file_size > MAX_ATTACHMENT_BYTES) {
				return json(res, 413, { error: "첨부파일은 각각 3MB 이하여야 합니다." });
			}
			const filePath = buildScheduleUploadPath(String(date), String(dept_code), String(file_name));
			const { data, error } = await supabase.storage.from(getStorageBucket()).createSignedUploadUrl(filePath);
			if (error || !data) {
				return json(res, 500, { error: error?.message || "Failed to create upload URL" });
			}
			return json(res, 200, { path: filePath, signedUrl: data.signedUrl });
		}

		if (pathname === "/api/schedules" && method === "POST") {
			const body = parseBody(req.body);
			const { date, dept_code, dept_name, content, file_name, file_data, file_mime, attachments } = body;

			if (!date || !dept_code || !dept_name) {
				return json(res, 400, { error: "Missing required fields" });
			}

			const isNoticeDept = String(dept_code) === "015";

			const { data: existingRow, error: existingError } = await supabase
				.from("schedules")
				.select("file_name, file_path, file_data")
				.eq("date", date)
				.eq("dept_code", dept_code)
				.maybeSingle();

			if (existingError) {
				return json(res, 500, { error: existingError.message });
			}

			const existingAttachments = getRowAttachments(existingRow as StoredScheduleRow);
			let nextAttachments: ScheduleAttachment[] = existingAttachments;

			if (Array.isArray(attachments)) {
				if (attachments.length > MAX_ATTACHMENTS_PER_SCHEDULE) {
					return json(res, 400, { error: "부서별 첨부파일은 최대 3개까지 등록할 수 있습니다." });
				}

				const resolvedAttachments: ScheduleAttachment[] = [];

				for (const inputAttachment of attachments) {
					const incomingName = String(inputAttachment?.file_name || "").trim();
					const incomingData = String(inputAttachment?.file_data || "").trim();
					const incomingMime = String(inputAttachment?.file_mime || file_mime || "application/octet-stream");
					const incomingPath = String(inputAttachment?.file_path || "").trim();

					// 브라우저가 Storage에 직접 올린 파일 (또는 기존 파일) — 경로로 참조
					if (incomingName && incomingPath && !incomingData.startsWith("data:") && !incomingData.startsWith("base64:")) {
						const existingMatch = existingAttachments.find((attachment) => attachment.file_path === incomingPath);
						if (existingMatch) {
							resolvedAttachments.push(existingMatch);
							continue;
						}
						if (!isValidScheduleUploadPath(incomingPath, String(dept_code))) {
							return json(res, 400, { error: "Invalid attachment file_path" });
						}
						resolvedAttachments.push({
							file_name: incomingName,
							file_path: incomingPath,
							file_data: getPublicUrl(incomingPath),
						});
						continue;
					}

					if (!incomingName || !incomingData) {
						return json(res, 400, { error: "attachments must include file_name and file_data" });
					}

					if (incomingData.startsWith("data:") || incomingData.startsWith("base64:")) {
						const parsed = incomingData.startsWith("base64:")
							? {
								mimeType: incomingMime,
								base64: incomingData.slice("base64:".length).replace(/\s+/g, ""),
							}
							: (parseDataUrl(incomingData) || (() => {
								const commaIndex = incomingData.indexOf(",");
								const rawPayload = commaIndex >= 0 ? incomingData.slice(commaIndex + 1) : incomingData;
								const cleaned = rawPayload.replace(/\s+/g, "");
								if (!cleaned) {
									return null;
								}

								return {
									mimeType: "application/octet-stream",
									base64: cleaned,
								};
							})());

						if (!parsed) {
							return json(res, 400, { error: "Invalid attachment file_data format" });
						}

						const safeFileName = sanitizeFileName(incomingName);
						const ext = safeFileName.includes(".") ? safeFileName.split(".").pop() : "bin";
						const filePath = `schedules/${date}/${dept_code}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
						const fileBuffer = Buffer.from(parsed.base64, "base64");

						if (fileBuffer.length > MAX_ATTACHMENT_BYTES) {
							return json(res, 413, { error: "첨부파일은 각각 3MB 이하여야 합니다." });
						}

						const { error: uploadError } = await supabase.storage
							.from(getStorageBucket())
							.upload(filePath, fileBuffer, {
								contentType: parsed.mimeType,
								upsert: true,
							});

						if (uploadError) {
							return json(res, 500, { error: uploadError.message });
						}

						resolvedAttachments.push({
							file_name: incomingName,
							file_path: filePath,
							file_data: getPublicUrl(filePath),
						});
					} else {
						const matched = existingAttachments.find(
							(attachment) => attachment.file_name === incomingName && attachment.file_data === incomingData,
						) || existingAttachments.find((attachment) => attachment.file_name === incomingName);

						if (matched) {
							resolvedAttachments.push(matched);
						} else {
							resolvedAttachments.push({
								file_name: incomingName,
								file_path: null,
								file_data: incomingData,
							});
						}
					}
				}

				nextAttachments = resolvedAttachments.slice(0, MAX_ATTACHMENTS_PER_SCHEDULE);
			} else if (typeof file_data === "string" && (file_data.startsWith("data:") || file_data.startsWith("base64:"))) {
				if (!file_name) {
					return json(res, 400, { error: "file_name is required when uploading file data" });
				}

				const parsed = file_data.startsWith("base64:")
					? {
						mimeType: typeof file_mime === "string" && file_mime ? file_mime : "application/octet-stream",
						base64: file_data.slice("base64:".length).replace(/\s+/g, ""),
					}
					: (parseDataUrl(file_data) || (() => {
						const commaIndex = file_data.indexOf(",");
						const rawPayload = commaIndex >= 0 ? file_data.slice(commaIndex + 1) : file_data;
						const cleaned = rawPayload.replace(/\s+/g, "");
						if (!cleaned) {
							return null;
						}

						return {
							mimeType: "application/octet-stream",
							base64: cleaned,
						};
					})());
				if (!parsed) {
					return json(res, 400, {
						error: "Invalid file_data format",
						detail: {
							length: file_data.length,
							hasComma: file_data.includes(","),
							prefix: file_data.slice(0, 40),
						},
					});
				}

				const safeFileName = sanitizeFileName(file_name);
				const ext = safeFileName.includes(".") ? safeFileName.split(".").pop() : "bin";
				const filePath = `schedules/${date}/${dept_code}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
				const fileBuffer = Buffer.from(parsed.base64, "base64");

				if (fileBuffer.length > MAX_ATTACHMENT_BYTES) {
					return json(res, 413, { error: "첨부파일은 3MB 이하여야 합니다." });
				}

				const { error: uploadError } = await supabase.storage
					.from(getStorageBucket())
					.upload(filePath, fileBuffer, {
						contentType: parsed.mimeType,
						upsert: true,
					});

				if (uploadError) {
					return json(res, 500, { error: uploadError.message });
				}

				nextAttachments = [{
					file_name,
					file_path: filePath,
					file_data: getPublicUrl(filePath),
				}];
			} else if (!file_name || !file_data) {
				nextAttachments = [];
			}

			const removedPaths = existingAttachments
				.map((attachment) => attachment.file_path)
				.filter((path): path is string => !!path)
				.filter((path) => !nextAttachments.some((attachment) => attachment.file_path === path));

			if (removedPaths.length > 0) {
				const { error: storageError } = await supabase.storage
					.from(getStorageBucket())
					.remove(removedPaths);

				if (storageError) {
					return json(res, 500, { error: storageError.message });
				}
			}

			const fileNames = nextAttachments.map((attachment) => attachment.file_name);
			const filePaths = nextAttachments
				.map((attachment) => attachment.file_path)
				.filter((path): path is string => !!path);
			const fileDataItems = nextAttachments.map((attachment) => attachment.file_data);

			const payload = {
				date,
				dept_code,
				dept_name,
				content: content || "",
				file_name: serializeStoredStringArray(fileNames),
				file_path: serializeStoredStringArray(filePaths),
				file_data: serializeStoredStringArray(fileDataItems),
				updated_at: new Date().toISOString(),
			};

			if (isNoticeDept) {
				const { data: previousNoticeRows, error: previousNoticeError } = await supabase
					.from("schedules")
					.select("id, file_path")
					.eq("dept_code", "015");

				if (previousNoticeError) {
					return json(res, 500, { error: previousNoticeError.message });
				}

				// 이번 저장에서 계속 사용하는 파일은 지우지 않음
				const previousNoticePaths = (previousNoticeRows || [])
					.flatMap((row: any) => parseStoredStringArray(row.file_path))
					.filter((path: string) => !filePaths.includes(path));
				if (previousNoticePaths.length > 0) {
					const { error: previousStorageDeleteError } = await supabase.storage
						.from(getStorageBucket())
						.remove(previousNoticePaths);

					if (previousStorageDeleteError) {
						return json(res, 500, { error: previousStorageDeleteError.message });
					}
				}

				const { error: deleteNoticeRowsError } = await supabase
					.from("schedules")
					.delete()
					.eq("dept_code", "015");

				if (deleteNoticeRowsError) {
					return json(res, 500, { error: deleteNoticeRowsError.message });
				}

				const { error: insertNoticeError } = await supabase
					.from("schedules")
					.insert(payload as never);

				if (insertNoticeError) {
					return json(res, 500, { error: insertNoticeError.message });
				}

				return json(res, 200, { success: true });
			}

			const { error } = await supabase
				.from("schedules")
				.upsert(payload as never, { onConflict: "date,dept_code" });

			if (error) {
				return json(res, 500, { error: error.message });
			}

			return json(res, 200, { success: true });
		}

		if (pathname === "/api/schedules" && method === "DELETE") {
			const body = parseBody(req.body);
			const { date, dept_code } = body;

			if (!date || !dept_code) {
				return json(res, 400, { error: "Missing required fields" });
			}

			const { data: existingRow, error: existingError } = await supabase
				.from("schedules")
				.select("file_path")
				.eq("date", date)
				.eq("dept_code", dept_code)
				.maybeSingle();

			if (existingError) {
				return json(res, 500, { error: existingError.message });
			}

			if (!existingRow) {
				return json(res, 404, { error: "Schedule not found" });
			}

			const filePaths = parseStoredStringArray(existingRow.file_path);
			if (filePaths.length > 0) {
				const { error: storageError } = await supabase.storage
					.from(getStorageBucket())
					.remove(filePaths);

				if (storageError) {
					return json(res, 500, { error: storageError.message });
				}
			}

			const { error: deleteError } = await supabase
				.from("schedules")
				.delete()
				.eq("date", date)
				.eq("dept_code", dept_code);

			if (deleteError) {
				return json(res, 500, { error: deleteError.message });
			}

			return json(res, 200, { success: true });
		}

		// Admin Settings API
		if (pathname === "/api/admin-settings/password" && method === "GET") {
			if (!(await isAdminRequest(req))) {
				return json(res, 403, { error: "Unauthorized" });
			}
			const { data, error } = await supabase
				.from("admin_settings")
				.select("setting_value")
				.eq("setting_key", "entry_password")
				.maybeSingle();

			if (error) {
				return json(res, 500, { error: error.message });
			}

			const password = data?.setting_value || "";
			return json(res, 200, { password });
		}

		if (pathname === "/api/admin-settings/password" && method === "POST") {
			if (!(await isAdminRequest(req))) {
				return json(res, 403, { error: "Unauthorized" });
			}
			const body = parseBody(req.body);
			const { password } = body;

			if (typeof password !== "string") {
				return json(res, 400, { error: "password must be a string" });
			}

			const { data: existing, error: selectError } = await supabase
				.from("admin_settings")
				.select("setting_value")
				.eq("setting_key", "entry_password")
				.maybeSingle();

			if (selectError) {
				return json(res, 500, { error: selectError.message });
			}

			if (safeEqual(String(existing?.setting_value ?? ""), password)) {
				return json(res, 200, { success: true, changed: false });
			}

			const { error } = await supabase
				.from("admin_settings")
				.upsert(
					{
						setting_key: "entry_password",
						setting_value: password,
						updated_at: new Date().toISOString(),
					} as never,
					{ onConflict: "setting_key" }
				);

			if (error) {
				return json(res, 500, { error: error.message });
			}

			return json(res, 200, { success: true, changed: true });
		}

		return json(res, 404, { error: "Not found" });
	} catch (error) {
		const message = error instanceof Error ? error.message : "Unknown error";
		console.error(message);
		return json(res, 500, { error: message });
	}
}
