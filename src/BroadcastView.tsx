import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Megaphone,
  X,
  Plus,
  Printer,
  Calendar as CalendarIcon,
  Clock,
  MapPin,
  User,
  Building2,
  FileText,
  MessageSquare,
  Edit3,
  Trash2,
  Download,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

const PAGE_SIZE = 15;

/**
 * 방송사용신청
 * - 목록은 한 줄 요약만 표시, 클릭하면 상세 팝업
 * - [방송사용 신청] 버튼으로 신청 폼
 * - [출력하기]는 기간을 골라 전체 내용을 인쇄
 */

export const BROADCAST_PERIODS = ['조회시간', '1교시', '2교시', '3교시', '4교시', '점심시간', '5교시', '6교시', '7교시', '종례시간'];
export const BROADCAST_LOCATIONS = ['1층 방송실', '소강당', '대강당', '운동장', '기타'];
/** 방송준비 필요사항 (체크박스). '전체'를 고르면 나머지는 비활성화 */
export const BROADCAST_PREP_ITEMS = ['마이크 1개', '마이크 2개', 'PPT교육', '동영상 교육', '부스용 카메라', '빔프로젝터', '노트북', '리허설 여부'];
const PREP_ALL = '전체';

/** "마이크 1개,PPT교육" → "마이크 1개, PPT교육" */
const formatPrepItems = (value?: string | null) => (value ? value.split(',').filter(Boolean).join(', ') : '');
/** 신청 부서 목록 (기존 방송 신청서와 동일한 순서) */
export const BROADCAST_DEPARTMENTS = [
  '교무기획부',
  '교육연구부',
  '교수학습지원부',
  '생활안전교육부',
  '과학정보교육부',
  '체육보건부',
  '상담복지부',
  '진로진학부',
  '1학년부',
  '2학년부',
  '3학년부',
  '행정실',
  '기타',
];

export type BroadcastEntry = {
  id?: number;
  dept_code: string;
  dept_name: string;
  applicant: string;
  event_name: string;
  broadcast_date: string;
  period: string;
  location: string;
  prep_items?: string | null;
  notes: string;
  request_date?: string | null;
  is_completed?: boolean;
  completed_at?: string | null;
  created_at?: string;
};

type FormState = {
  id?: number;
  deptChoice: string;
  deptEtc: string;
  applicant: string;
  event_name: string;
  broadcast_date: string;
  period: string;
  locationChoice: string;
  locationEtc: string;
  prepItems: string[];
  notes: string;
  request_date: string;
};

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const pad = (n: number) => String(n).padStart(2, '0');
const toDateString = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 2026-11-30 → 2026.11.30(월) */
export const formatBroadcastDate = (value: string) => {
  const d = new Date(`${value}T00:00:00`);
  const day = Number.isNaN(d.getTime()) ? '' : `(${WEEKDAYS[d.getDay()]})`;
  return `${value.replace(/-/g, '.')}${day}`;
};

/** 신청일자 (값이 없던 기존 신청은 등록일로 대신 표시) */
const getRequestDate = (entry: BroadcastEntry) => {
  if (entry.request_date) return entry.request_date;
  if (!entry.created_at) return '';
  const d = new Date(entry.created_at);
  return Number.isNaN(d.getTime()) ? '' : toDateString(d);
};

const periodIndex = (period: string) => {
  const idx = BROADCAST_PERIODS.indexOf(period);
  return idx === -1 ? 99 : idx;
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const emptyForm = (): FormState => ({
  deptChoice: '',
  deptEtc: '',
  applicant: '',
  event_name: '',
  broadcast_date: toDateString(new Date()),
  period: '',
  locationChoice: '',
  locationEtc: '',
  prepItems: [],
  notes: '',
  request_date: toDateString(new Date()),
});

const toForm = (entry: BroadcastEntry): FormState => {
  const isEtc = entry.location.startsWith('기타');
  const isDeptEtc = !BROADCAST_DEPARTMENTS.includes(entry.dept_name) || entry.dept_name.startsWith('기타');
  return {
    id: entry.id,
    deptChoice: isDeptEtc ? '기타' : entry.dept_name,
    deptEtc: isDeptEtc ? entry.dept_name.replace(/^기타:?\s*/, '') : '',
    applicant: entry.applicant,
    event_name: entry.event_name,
    broadcast_date: entry.broadcast_date,
    period: entry.period,
    locationChoice: isEtc ? '기타' : entry.location,
    locationEtc: isEtc ? entry.location.replace(/^기타:?\s*/, '') : '',
    prepItems: (entry.prep_items || '').split(',').filter(Boolean),
    notes: entry.notes || '',
    request_date: getRequestDate(entry),
  };
};

const inputClass =
  'w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] focus:border-transparent outline-none bg-white';
const labelClass = 'text-sm font-bold text-[#334155] flex items-center gap-2';

const Required = () => <span className="text-red-500">*</span>;

type Props = {
  onClose: () => void;
};

const BroadcastView: React.FC<Props> = ({ onClose }) => {
  const [items, setItems] = useState<BroadcastEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [detail, setDetail] = useState<BroadcastEntry | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // 새 신청 제출 완료 안내 팝업
  const [isSubmitDoneOpen, setIsSubmitDoneOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isPrintOpen, setIsPrintOpen] = useState(false);
  // 기간 선택 창을 출력용/엑셀용으로 함께 사용
  const [periodMode, setPeriodMode] = useState<'print' | 'excel'>('print');
  const [printStart, setPrintStart] = useState(() => {
    const now = new Date();
    return toDateString(new Date(now.getFullYear(), now.getMonth(), 1));
  });
  const [printEnd, setPrintEnd] = useState(() => {
    const now = new Date();
    return toDateString(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  });
  const [isPrinting, setIsPrinting] = useState(false);

  const fetchItems = async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/broadcasts');
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setLoadError((body && body.error) || `HTTP ${res.status}`);
        return;
      }
      setItems(Array.isArray(body) ? body : []);
    } catch (err) {
      console.error('Failed to fetch broadcasts', err);
      setLoadError('네트워크 오류');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchItems();
  }, []);

  const today = toDateString(new Date());

  // 실제 진행 날짜 기준 정렬 (입력한 날짜와 무관)
  //  - 오늘 이후: 날짜 빠른 순 → 같은 날은 교시 순
  //  - 지난 방송: 아래쪽에 최근 것부터
  //  - 방송완료 처리된 항목은 '완료된 방송신청'에서 최근 방송일자부터
  const { upcomingItems, pastItems, completedItems } = useMemo(() => {
    const byDateThenPeriod = (a: BroadcastEntry, b: BroadcastEntry) =>
      a.broadcast_date === b.broadcast_date
        ? periodIndex(a.period) - periodIndex(b.period)
        : a.broadcast_date.localeCompare(b.broadcast_date);
    const recentFirst = (a: BroadcastEntry, b: BroadcastEntry) =>
      a.broadcast_date === b.broadcast_date ? byDateThenPeriod(a, b) : -byDateThenPeriod(a, b);
    const active = items.filter((x) => !x.is_completed);
    return {
      upcomingItems: active.filter((x) => x.broadcast_date >= today).sort(byDateThenPeriod),
      pastItems: active.filter((x) => x.broadcast_date < today).sort(recentFirst),
      completedItems: items.filter((x) => x.is_completed).sort(recentFirst),
    };
  }, [items, today]);
  const sortedItems = useMemo(() => [...upcomingItems, ...pastItems], [upcomingItems, pastItems]);

  // 진행 중 / 완료된 방송신청 전환 + 15개씩 페이지
  const [listMode, setListMode] = useState<'active' | 'completed'>('active');
  const [page, setPage] = useState(1);
  const [completingId, setCompletingId] = useState<number | null>(null);
  const listItems = listMode === 'active' ? sortedItems : completedItems;
  const totalPages = Math.max(1, Math.ceil(listItems.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageOffset = (currentPage - 1) * PAGE_SIZE;
  const pagedItems = listItems.slice(pageOffset, pageOffset + PAGE_SIZE);

  const switchMode = (mode: 'active' | 'completed') => {
    setListMode(mode);
    setPage(1);
  };

  const handleToggleComplete = async (item: BroadcastEntry, completed: boolean) => {
    if (!item.id) return;
    const label = `${formatBroadcastDate(item.broadcast_date)} ${item.period} 「${item.event_name.slice(0, 30)}」`;
    if (!window.confirm(completed ? `${label}을(를) 방송완료 처리할까요?` : `${label}의 완료를 취소할까요?`)) return;
    setCompletingId(item.id);
    try {
      const res = await fetch(`/api/broadcasts/${item.id}/complete`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ completed }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert('처리 실패: ' + (body.error || `HTTP ${res.status}`));
        return;
      }
      await fetchItems();
    } catch (err) {
      console.error('Failed to toggle broadcast completion', err);
      alert('처리 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.');
    } finally {
      setCompletingId(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;

    if (!form.deptChoice) return alert('부서를 선택해 주세요.');
    if (form.deptChoice === '기타' && !form.deptEtc.trim()) return alert('기타 부서명을 입력해 주세요.');
    const deptName = form.deptChoice === '기타' ? `기타: ${form.deptEtc.trim()}` : form.deptChoice;
    if (!form.applicant.trim()) return alert('성함을 입력해 주세요.');
    if (!form.event_name.trim()) return alert('행사명과 사유를 입력해 주세요.');
    if (!form.broadcast_date) return alert('방송일자를 선택해 주세요.');
    if (!form.period) return alert('교시를 선택해 주세요.');
    if (!form.locationChoice) return alert('장소를 선택해 주세요.');
    if (form.locationChoice === '기타' && !form.locationEtc.trim()) return alert('기타 장소를 입력해 주세요.');
    if (!form.request_date) return alert('신청일자를 선택해 주세요.');

    const location = form.locationChoice === '기타' ? `기타: ${form.locationEtc.trim()}` : form.locationChoice;

    setIsSaving(true);
    try {
      const res = await fetch('/api/broadcasts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: form.id,
          dept_code: form.deptChoice,
          dept_name: deptName,
          applicant: form.applicant.trim(),
          event_name: form.event_name.trim(),
          broadcast_date: form.broadcast_date,
          period: form.period,
          location,
          prep_items: form.prepItems.includes(PREP_ALL) ? [PREP_ALL] : form.prepItems,
          notes: form.notes.trim(),
          request_date: form.request_date,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert('저장 실패: ' + (body.error || `HTTP ${res.status}`));
        return;
      }
      const isNew = !form.id;
      setForm(null);
      setDetail(null);
      fetchItems();
      if (isNew) setIsSubmitDoneOpen(true);
    } catch (err) {
      console.error('Failed to save broadcast', err);
      alert('저장 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (entry: BroadcastEntry) => {
    if (!entry.id) return;
    if (!window.confirm('이 방송사용 신청을 삭제하시겠습니까?')) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/broadcasts/${entry.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert('삭제 실패: ' + (body.error || `HTTP ${res.status}`));
        return;
      }
      setDetail(null);
      fetchItems();
    } catch (err) {
      console.error('Failed to delete broadcast', err);
      alert('삭제 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.');
    } finally {
      setIsDeleting(false);
    }
  };

  // 엑셀 저장: 선택한 기간(방송일자 기준)의 전체 신청(완료 포함, 진행 날짜순) → 방송사용신청_YYYYMMDD.xlsx
  const handleExportExcel = async () => {
    if (!printStart || !printEnd) return alert('기간을 선택해 주세요.');
    if (printStart > printEnd) return alert('시작일은 종료일보다 늦을 수 없습니다.');
    setIsPrinting(true);
    try {
      const res = await fetch(`/api/broadcasts?start=${printStart}&end=${printEnd}`);
      const body = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(body)) {
        alert('불러오기 실패: ' + ((body && body.error) || `HTTP ${res.status}`));
        return;
      }
      if (body.length === 0) {
        alert('해당 기간에 방송사용 신청 내역이 없습니다.');
        return;
      }
      const XLSX = await import('xlsx');
      const rows = (body as BroadcastEntry[])
        .sort((a, b) =>
          a.broadcast_date === b.broadcast_date
            ? periodIndex(a.period) - periodIndex(b.period)
            : a.broadcast_date.localeCompare(b.broadcast_date),
        )
        .map((r, i) => ({
          번호: i + 1,
          방송일자: formatBroadcastDate(r.broadcast_date),
          교시: r.period,
          부서: r.dept_name,
          신청자: r.applicant,
          '행사명(교육명)과 사유': r.event_name,
          장소: r.location,
          방송준비: formatPrepItems(r.prep_items),
          기타사항: r.notes || '',
          신청일자: getRequestDate(r) ? formatBroadcastDate(getRequestDate(r)) : '',
          방송완료: r.is_completed ? '완료' : '',
        }));
      const worksheet = XLSX.utils.json_to_sheet(rows);
      worksheet['!cols'] = [{ wch: 6 }, { wch: 16 }, { wch: 10 }, { wch: 16 }, { wch: 10 }, { wch: 50 }, { wch: 16 }, { wch: 30 }, { wch: 40 }, { wch: 16 }, { wch: 10 }];
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, '방송사용신청');
      XLSX.writeFile(workbook, `방송사용신청_${today.replace(/-/g, '')}.xlsx`);
      setIsPrintOpen(false);
    } catch (err) {
      console.error('Failed to export broadcasts to Excel', err);
      alert('엑셀 저장 중 오류가 발생했습니다.');
    } finally {
      setIsPrinting(false);
    }
  };

  const handlePrint = async () => {
    if (!printStart || !printEnd) return alert('출력 기간을 선택해 주세요.');
    if (printStart > printEnd) return alert('시작일은 종료일보다 늦을 수 없습니다.');

    // 팝업 차단을 피하려면 클릭 직후 창을 먼저 연다
    const printWindow = window.open('', '_blank', 'width=1100,height=800');
    if (!printWindow) {
      alert('팝업이 차단되어 인쇄 창을 열 수 없습니다. 팝업 허용 후 다시 시도해 주세요.');
      return;
    }

    setIsPrinting(true);
    try {
      const res = await fetch(`/api/broadcasts?start=${printStart}&end=${printEnd}`);
      const body = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(body)) {
        printWindow.close();
        alert('불러오기 실패: ' + ((body && body.error) || `HTTP ${res.status}`));
        return;
      }

      const rows = (body as BroadcastEntry[]).sort((a, b) =>
        a.broadcast_date === b.broadcast_date
          ? periodIndex(a.period) - periodIndex(b.period)
          : a.broadcast_date.localeCompare(b.broadcast_date),
      );

      const rowsHtml = rows.length
        ? rows
            .map(
              (r, i) => `
            <tr>
              <td class="c">${i + 1}</td>
              <td class="nowrap">${escapeHtml(formatBroadcastDate(r.broadcast_date))}</td>
              <td class="nowrap">${escapeHtml(r.period)}</td>
              <td>${escapeHtml(r.dept_name)}</td>
              <td>${escapeHtml(r.applicant)}</td>
              <td class="pre">${escapeHtml(r.event_name)}</td>
              <td>${escapeHtml(r.location)}</td>
              <td>${escapeHtml(formatPrepItems(r.prep_items))}</td>
              <td class="pre">${escapeHtml(r.notes || '')}</td>
              <td class="nowrap">${escapeHtml(getRequestDate(r) ? formatBroadcastDate(getRequestDate(r)) : '')}</td>
            </tr>`,
            )
            .join('')
        : '<tr><td colspan="10" class="c empty">해당 기간에 신청 내역이 없습니다.</td></tr>';

      printWindow.document.open();
      printWindow.document.write(`<!DOCTYPE html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <title>방송사용신청 출력</title>
    <style>
      @page { size: A4 landscape; margin: 10mm; }
      body { font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif; margin: 24px; color: #0f172a; }
      h1 { margin: 0 0 6px; font-size: 20px; }
      p { margin: 0 0 16px; color: #475569; font-size: 12px; }
      table { width: 100%; border-collapse: collapse; }
      th, td { border: 1px solid #cbd5e1; padding: 7px 8px; font-size: 12px; vertical-align: top; word-break: break-word; }
      th { background: #f1f5f9; text-align: left; white-space: nowrap; }
      .c { text-align: center; }
      .nowrap { white-space: nowrap; }
      .pre { white-space: pre-wrap; }
      .empty { color: #94a3b8; padding: 24px; }
      @media print { body { margin: 0; } }
    </style>
  </head>
  <body>
    <h1>방송사용신청 현황</h1>
    <p>기간: ${escapeHtml(formatBroadcastDate(printStart))} ~ ${escapeHtml(formatBroadcastDate(printEnd))} · 총 ${rows.length}건 · 출력일: ${escapeHtml(formatBroadcastDate(today))}</p>
    <table>
      <thead>
        <tr>
          <th style="width:4%">번호</th>
          <th style="width:10%">방송일자</th>
          <th style="width:6%">교시</th>
          <th style="width:10%">부서</th>
          <th style="width:7%">신청자</th>
          <th style="width:20%">행사명(교육명)과 사유</th>
          <th style="width:9%">장소</th>
          <th style="width:13%">방송준비</th>
          <th style="width:12%">기타 사항</th>
          <th style="width:9%">신청일자</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </body>
</html>`);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        printWindow.print();
      }, 300);
      setIsPrintOpen(false);
    } catch (err) {
      console.error('Failed to print broadcasts', err);
      printWindow.close();
      alert('출력 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.');
    } finally {
      setIsPrinting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="bg-white rounded-3xl shadow-xl border border-[#e2e8f0] overflow-hidden">
        <div className="bg-[#0f172a] p-6 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-blue-500/20 p-2 rounded-xl">
              <Megaphone size={24} className="text-blue-400" />
            </div>
            <div>
              <h2 className="text-xl font-bold whitespace-nowrap">
                {listMode === 'active' ? '방송사용신청 현황' : '완료된 방송신청'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {listMode === 'active'
                  ? '항목을 누르면 자세한 내용을 볼 수 있습니다. 방송이 끝난 항목은 [방송완료] 칸을 체크하세요.'
                  : '방송완료 처리된 신청입니다. 체크를 해제하면 신청 현황으로 돌아갑니다.'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors">
            <X size={24} />
          </button>
        </div>

        {/* 목록: 한 줄 요약 */}
        <div className="overflow-x-auto">
          {isLoading ? (
            <p className="px-6 py-12 text-center text-slate-400">불러오는 중...</p>
          ) : loadError ? (
            <p className="px-6 py-12 text-center text-red-500">목록을 불러오지 못했습니다: {loadError}</p>
          ) : listItems.length === 0 ? (
            <p className="px-6 py-12 text-center text-slate-400 italic">
              {listMode === 'active' ? '신청된 방송 사용 내역이 없습니다.' : '완료된 방송신청이 없습니다.'}
            </p>
          ) : (
            <table className="w-full text-left border-collapse table-fixed">
              <thead className="sticky top-0 z-10">
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="w-[150px] px-5 py-3 text-xs font-bold text-slate-500">방송일자</th>
                  <th className="w-[90px] px-3 py-3 text-xs font-bold text-slate-500">교시</th>
                  <th className="w-[130px] px-3 py-3 text-xs font-bold text-slate-500">부서</th>
                  <th className="px-3 py-3 text-xs font-bold text-slate-500">행사명</th>
                  <th className="w-[130px] px-3 py-3 text-xs font-bold text-slate-500">장소</th>
                  <th className="w-[90px] px-3 py-3 text-xs font-bold text-slate-500">신청자</th>
                  <th className="w-[120px] px-4 py-3 text-xs font-bold text-slate-500 text-center">
                    방송완료
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedItems.map((item, i) => {
                  const index = pageOffset + i;
                  const isPast = listMode === 'completed' || item.broadcast_date < today;
                  const isFirstPast = listMode === 'active' && isPast && index === upcomingItems.length;
                  return (
                    <React.Fragment key={item.id}>
                    {isFirstPast && (
                      <tr className="bg-slate-50">
                        <td colSpan={7} className="px-5 py-2 text-xs font-bold text-slate-400">지난 신청</td>
                      </tr>
                    )}
                    <tr
                      onClick={() => setDetail(item)}
                      className={`cursor-pointer hover:bg-blue-50/60 transition-colors ${isPast ? 'text-slate-400' : 'text-slate-700'}`}
                    >
                      <td className="px-5 py-3 text-sm font-semibold whitespace-nowrap">
                        {formatBroadcastDate(item.broadcast_date)}
                        {item.broadcast_date === today && (
                          <span className="ml-1.5 text-[10px] font-bold text-white bg-[#3b82f6] px-1.5 py-0.5 rounded">오늘</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-sm whitespace-nowrap">{item.period}</td>
                      <td className="px-3 py-3 text-sm truncate">{item.dept_name}</td>
                      <td className={`px-3 py-3 text-sm truncate ${isPast ? '' : 'font-bold text-slate-900'}`}>{item.event_name}</td>
                      <td className="px-3 py-3 text-sm truncate">{item.location}</td>
                      <td className="px-3 py-3 text-sm truncate">{item.applicant}</td>
                      <td className="px-4 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                        <label
                          className={`inline-flex items-center justify-center p-2 rounded-lg ${
                            completingId === item.id ? 'cursor-wait opacity-50' : 'cursor-pointer hover:bg-emerald-50'
                          }`}
                          title={listMode === 'active' ? '방송완료 처리' : '체크 해제 시 완료 취소'}
                        >
                          <input
                            type="checkbox"
                            checked={listMode === 'completed'}
                            disabled={completingId === item.id}
                            onChange={(e) => handleToggleComplete(item, e.target.checked)}
                            className="w-5 h-5 accent-emerald-600 cursor-pointer disabled:cursor-wait"
                            aria-label="방송완료"
                          />
                        </label>
                      </td>
                    </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* 페이지 이동 (15개씩) */}
        {listItems.length > PAGE_SIZE && (
          <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-center gap-1">
            <button
              onClick={() => setPage(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 transition-colors"
              title="이전 페이지"
            >
              <ChevronLeft size={18} />
            </button>
            {Array.from({ length: totalPages }, (_, n) => n + 1).map((n) => (
              <button
                key={n}
                onClick={() => setPage(n)}
                className={`min-w-[36px] h-9 px-2 rounded-lg text-sm font-bold transition-colors ${
                  n === currentPage ? 'bg-[#3b82f6] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {n}
              </button>
            ))}
            <button
              onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage === totalPages}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 transition-colors"
              title="다음 페이지"
            >
              <ChevronRight size={18} />
            </button>
            <span className="ml-3 text-xs text-slate-400">
              총 {listItems.length}건 · {currentPage}/{totalPages} 페이지
            </span>
          </div>
        )}

        <div className="p-6 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-center gap-3">
          {listMode === 'completed' ? (
            <button
              onClick={() => switchMode('active')}
              className="bg-[#0f172a] text-white px-8 py-3 rounded-xl font-bold hover:bg-[#1e293b] transition-all shadow-lg flex items-center gap-2"
            >
              <ArrowLeft size={18} />
              신청 현황으로
              <span className="ml-0.5 px-2 py-0.5 rounded-full bg-white/15 text-xs">{sortedItems.length}</span>
            </button>
          ) : (
          <>
          <button
            onClick={() => setForm(emptyForm())}
            className="bg-[#3b82f6] text-white px-8 py-3 rounded-xl font-bold hover:bg-[#2563eb] transition-all shadow-lg shadow-blue-100 flex items-center gap-2"
          >
            <Plus size={20} />
            방송사용 신청
          </button>
          <button
            onClick={() => switchMode('completed')}
            className="bg-white text-[#0f172a] px-6 py-3 rounded-xl font-bold border border-slate-300 hover:bg-slate-100 transition-all flex items-center gap-2"
          >
            <CheckCircle2 size={18} className="text-emerald-600" />
            완료된 방송신청
            <span className="ml-0.5 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs">{completedItems.length}</span>
          </button>
          <button
            onClick={() => {
              setPeriodMode('print');
              setIsPrintOpen(true);
            }}
            className="bg-white text-[#0f172a] px-6 py-3 rounded-xl font-bold border border-slate-300 hover:bg-slate-100 transition-all flex items-center gap-2"
          >
            <Printer size={18} />
            출력하기
          </button>
          <button
            onClick={() => {
              setPeriodMode('excel');
              setIsPrintOpen(true);
            }}
            className="bg-emerald-600 text-white px-6 py-3 rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 flex items-center gap-2"
          >
            <Download size={18} />
            엑셀 저장
          </button>
          </>
          )}
        </div>
      </div>

      {/* 상세 팝업 */}
      <AnimatePresence>
        {detail && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm" onClick={() => setDetail(null)}>
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-3xl shadow-2xl border border-[#e2e8f0] w-full max-w-lg overflow-hidden"
            >
              <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
                <div className="flex items-center gap-3">
                  <div className="bg-blue-50 p-2 rounded-xl text-blue-600">
                    <Megaphone size={20} />
                  </div>
                  <h3 className="text-xl font-bold text-[#0f172a]">방송사용 신청 내용</h3>
                </div>
                <button onClick={() => setDetail(null)} className="text-[#94a3b8] hover:text-[#1e293b]">
                  <X size={24} />
                </button>
              </div>
              <dl className="p-6 space-y-4 text-sm">
                {[
                  { icon: <CalendarIcon size={14} />, label: '방송일자', value: formatBroadcastDate(detail.broadcast_date) },
                  { icon: <Clock size={14} />, label: '교시', value: detail.period },
                  { icon: <Building2 size={14} />, label: '부서', value: detail.dept_name },
                  { icon: <User size={14} />, label: '신청자', value: detail.applicant },
                  { icon: <MapPin size={14} />, label: '장소', value: detail.location },
                  { icon: <FileText size={14} />, label: '행사명(교육명)과 사유', value: detail.event_name },
                  { icon: <CheckCircle2 size={14} />, label: '방송준비 필요사항', value: formatPrepItems(detail.prep_items) || '-' },
                  { icon: <MessageSquare size={14} />, label: '기타 사항', value: detail.notes || '-' },
                  { icon: <CalendarIcon size={14} />, label: '신청일자', value: getRequestDate(detail) ? formatBroadcastDate(getRequestDate(detail)) : '-' },
                ].map((row) => (
                  <div key={row.label} className="grid grid-cols-[180px_1fr] gap-3">
                    <dt className="text-slate-500 font-bold flex items-center gap-1.5">
                      {row.icon}
                      {row.label}
                    </dt>
                    <dd className="text-slate-900 whitespace-pre-wrap break-words">{row.value}</dd>
                  </div>
                ))}
              </dl>
              <div className="p-6 pt-0 flex gap-3">
                <button
                  onClick={() => setDetail(null)}
                  className="flex-1 px-6 py-3 rounded-xl font-bold border border-[#e2e8f0] text-[#64748b] hover:bg-[#f8fafc] transition-colors"
                >
                  닫기
                </button>
                <button
                  onClick={() => handleDelete(detail)}
                  disabled={isDeleting}
                  className="flex-1 px-6 py-3 rounded-xl font-bold bg-red-500 text-white hover:bg-red-600 disabled:bg-red-300 transition-colors flex items-center justify-center gap-2"
                >
                  <Trash2 size={18} />
                  {isDeleting ? '삭제 중...' : '삭제'}
                </button>
                <button
                  onClick={() => {
                    setForm(toForm(detail));
                    setDetail(null);
                  }}
                  className="flex-1 px-6 py-3 rounded-xl font-bold bg-[#3b82f6] text-white hover:bg-[#2563eb] transition-colors flex items-center justify-center gap-2"
                >
                  <Edit3 size={18} />
                  수정
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 신청 / 수정 폼 */}
      <AnimatePresence>
        {form && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl border border-[#e2e8f0] w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden"
            >
              <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc] shrink-0">
                <div className="flex items-center gap-3">
                  <div className="bg-blue-50 p-2 rounded-xl text-blue-600">
                    <Megaphone size={20} />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-[#0f172a]">{form.id ? '오금중 방송사용 신청 수정' : '오금중 방송사용 신청'}</h3>
                    <p className="text-xs text-slate-500 mt-0.5"><Required /> 표시는 필수 항목입니다.</p>
                  </div>
                </div>
                <button onClick={() => setForm(null)} className="text-[#94a3b8] hover:text-[#1e293b]">
                  <X size={24} />
                </button>
              </div>

              <form onSubmit={handleSave} className="p-6 space-y-6 overflow-y-auto">
                <div className="space-y-2">
                  <label className={labelClass}>1. 부서를 선택해 주세요 <Required /></label>
                  <select
                    value={form.deptChoice}
                    onChange={(e) => setForm({ ...form, deptChoice: e.target.value })}
                    className={inputClass}
                  >
                    <option value="">부서 선택</option>
                    {BROADCAST_DEPARTMENTS.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  {form.deptChoice === '기타' && (
                    <input
                      type="text"
                      value={form.deptEtc}
                      onChange={(e) => setForm({ ...form, deptEtc: e.target.value })}
                      placeholder="부서명을 입력하세요"
                      maxLength={40}
                      className={inputClass}
                      autoFocus
                    />
                  )}
                </div>

                <div className="space-y-2">
                  <label className={labelClass}>2. 성함을 적어주세요. <Required /></label>
                  <input
                    type="text"
                    value={form.applicant}
                    onChange={(e) => setForm({ ...form, applicant: e.target.value })}
                    placeholder="이름 입력"
                    maxLength={50}
                    className={inputClass}
                  />
                </div>

                <div className="space-y-2">
                  <label className={labelClass}>3. 행사명(교육명)과 사유를 작성해 주세요. <Required /></label>
                  <p className="text-xs text-slate-400">(예 : 아침 방송 교육, 입학식, 영화제)</p>
                  <textarea
                    value={form.event_name}
                    onChange={(e) => setForm({ ...form, event_name: e.target.value })}
                    maxLength={1000}
                    className={`${inputClass} h-24 resize-none`}
                  />
                </div>

                <div className="space-y-2">
                  <label className={labelClass}>4. 방송일자 및 교시를 선택해 주세요. <Required /></label>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="date"
                      value={form.broadcast_date}
                      onChange={(e) => setForm({ ...form, broadcast_date: e.target.value })}
                      className={inputClass}
                    />
                    <select
                      value={form.period}
                      onChange={(e) => setForm({ ...form, period: e.target.value })}
                      className={inputClass}
                    >
                      <option value="">교시 선택</option>
                      {BROADCAST_PERIODS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                  {form.broadcast_date && (
                    <p className="text-xs text-slate-500">선택한 날짜: {formatBroadcastDate(form.broadcast_date)}</p>
                  )}
                </div>

                <div className="space-y-2">
                  <label className={labelClass}>5. 방송이 필요한 장소를 선택해 주세요. <Required /></label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {BROADCAST_LOCATIONS.map((loc) => (
                      <label
                        key={loc}
                        className={`flex items-center gap-2 px-4 py-3 rounded-xl border cursor-pointer transition-colors ${
                          form.locationChoice === loc ? 'border-[#3b82f6] bg-blue-50 text-[#1d4ed8] font-bold' : 'border-[#e2e8f0] hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name="broadcast-location"
                          value={loc}
                          checked={form.locationChoice === loc}
                          onChange={() => setForm({ ...form, locationChoice: loc })}
                          className="accent-[#3b82f6]"
                        />
                        {loc}
                      </label>
                    ))}
                  </div>
                  {form.locationChoice === '기타' && (
                    <input
                      type="text"
                      value={form.locationEtc}
                      onChange={(e) => setForm({ ...form, locationEtc: e.target.value })}
                      placeholder="기타 장소를 입력하세요"
                      maxLength={100}
                      className={inputClass}
                      autoFocus
                    />
                  )}
                </div>

                <div className="space-y-2">
                  <label className={labelClass}>6. 방송 준비에 필요한 사항을 모두 체크해 주세요.</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {[...BROADCAST_PREP_ITEMS, PREP_ALL].map((item) => {
                      const allSelected = form.prepItems.includes(PREP_ALL);
                      const checked = form.prepItems.includes(item);
                      // 마이크 1개 / 마이크 2개는 둘 중 하나만 선택
                      const otherMic = item === '마이크 1개' ? '마이크 2개' : item === '마이크 2개' ? '마이크 1개' : '';
                      const disabled = (item !== PREP_ALL && allSelected) || (otherMic !== '' && form.prepItems.includes(otherMic));
                      return (
                        <label
                          key={item}
                          className={`flex items-center gap-2 px-4 py-3 rounded-xl border transition-colors ${
                            disabled
                              ? 'border-[#e2e8f0] bg-slate-50 text-slate-300 cursor-not-allowed'
                              : checked
                                ? 'border-[#3b82f6] bg-blue-50 text-[#1d4ed8] font-bold cursor-pointer'
                                : 'border-[#e2e8f0] hover:bg-slate-50 cursor-pointer'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={(e) => {
                              let next: string[];
                              if (item === PREP_ALL) next = e.target.checked ? [PREP_ALL] : [];
                              else next = e.target.checked ? [...form.prepItems, item] : form.prepItems.filter((x) => x !== item);
                              setForm({ ...form, prepItems: next });
                            }}
                            className="accent-[#3b82f6]"
                          />
                          {item}
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className={labelClass}>7. 기타 사항이 있으시면 작성해 주세요.</label>
                  <textarea
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    placeholder="예) 외부강사 여부 등"
                    maxLength={2000}
                    className={`${inputClass} h-24 resize-none placeholder:text-slate-400 focus:placeholder:text-transparent`}
                  />
                </div>

                <div className="space-y-2">
                  <label className={labelClass}>8. 신청일자를 선택해 주세요. <Required /></label>
                  <input
                    type="date"
                    value={form.request_date}
                    onChange={(e) => setForm({ ...form, request_date: e.target.value })}
                    className={`${inputClass} sm:w-1/2`}
                  />
                  {form.request_date && (
                    <p className="text-xs text-slate-500">선택한 날짜: {formatBroadcastDate(form.request_date)}</p>
                  )}
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setForm(null)}
                    className="flex-1 px-6 py-3 rounded-xl font-bold border border-[#e2e8f0] text-[#64748b] hover:bg-[#f8fafc] transition-colors"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="flex-1 px-6 py-3 rounded-xl font-bold bg-[#3b82f6] text-white hover:bg-[#2563eb] disabled:bg-blue-300 transition-colors shadow-lg shadow-blue-100"
                  >
                    {isSaving ? '저장 중...' : form.id ? '수정 저장' : '제출'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 제출 완료 안내 */}
      <AnimatePresence>
        {isSubmitDoneOpen && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm" onClick={() => setIsSubmitDoneOpen(false)}>
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              className="bg-white rounded-3xl shadow-2xl border border-[#e2e8f0] w-full max-w-md overflow-hidden"
            >
              <div className="p-8 flex flex-col items-center text-center gap-4">
                <div className="bg-emerald-50 p-3 rounded-full text-emerald-600">
                  <CheckCircle2 size={36} />
                </div>
                <h3 className="text-xl font-bold text-[#0f172a]">방송사용 신청이 완료 되었습니다.</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  방송 담당자에게 방송사용 신청을 하셨다는 메시지 부탁드립니다.
                  <br />
                  감사합니다.😊
                </p>
                <button
                  onClick={() => setIsSubmitDoneOpen(false)}
                  autoFocus
                  className="mt-2 w-full px-6 py-3 rounded-xl font-bold bg-[#3b82f6] text-white hover:bg-[#2563eb] transition-colors"
                >
                  확인
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 출력 기간 선택 */}
      <AnimatePresence>
        {isPrintOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl border border-[#e2e8f0] w-full max-w-md overflow-hidden"
            >
              <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-xl ${periodMode === 'excel' ? 'bg-emerald-50 text-emerald-600' : 'bg-blue-50 text-blue-600'}`}>
                    {periodMode === 'excel' ? <Download size={20} /> : <Printer size={20} />}
                  </div>
                  <h3 className="text-xl font-bold text-[#0f172a]">
                    {periodMode === 'excel' ? '방송사용신청 엑셀 저장' : '방송사용신청 출력'}
                  </h3>
                </div>
                <button onClick={() => setIsPrintOpen(false)} className="text-[#94a3b8] hover:text-[#1e293b]">
                  <X size={24} />
                </button>
              </div>
              <div className="p-6 space-y-5">
                <p className="text-sm text-slate-500">
                  방송일자 기준으로 기간 안의 모든 신청 내용을 {periodMode === 'excel' ? '엑셀로 저장' : '출력'}합니다. (완료된 방송신청 포함)
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-[#475569]">시작일</label>
                    <input type="date" value={printStart} onChange={(e) => setPrintStart(e.target.value)} className={inputClass} />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-[#475569]">종료일</label>
                    <input type="date" value={printEnd} onChange={(e) => setPrintEnd(e.target.value)} className={inputClass} />
                  </div>
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={() => setIsPrintOpen(false)}
                    className="flex-1 px-6 py-3 rounded-xl font-bold border border-[#e2e8f0] text-[#64748b] hover:bg-[#f8fafc] transition-colors"
                  >
                    취소
                  </button>
                  {periodMode === 'excel' ? (
                    <button
                      onClick={handleExportExcel}
                      disabled={isPrinting}
                      className="flex-1 px-6 py-3 rounded-xl font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-emerald-300 transition-colors flex items-center justify-center gap-2"
                    >
                      <Download size={18} />
                      {isPrinting ? '준비 중...' : '엑셀 저장'}
                    </button>
                  ) : (
                    <button
                      onClick={handlePrint}
                      disabled={isPrinting}
                      className="flex-1 px-6 py-3 rounded-xl font-bold bg-[#0f172a] text-white hover:bg-[#1e293b] disabled:bg-slate-400 transition-colors flex items-center justify-center gap-2"
                    >
                      <Printer size={18} />
                      {isPrinting ? '준비 중...' : '출력하기'}
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default BroadcastView;
