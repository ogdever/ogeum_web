import { timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const SETTING_KEY = "letter_completion_password";
export const isCompletionPassword = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9]{3}$/.test(value);

export async function saveCompletionPassword(supabase: SupabaseClient, password: unknown) {
  if (!isCompletionPassword(password)) return { status: 400, body: { error: "암호는 숫자 3자리로 입력해 주세요." } };
  const { error } = await supabase.from("admin_settings").upsert(
    { setting_key: SETTING_KEY, setting_value: password, updated_at: new Date().toISOString() },
    { onConflict: "setting_key" },
  );
  if (error) throw error;
  return { status: 200, body: { success: true } };
}

export async function completeLetter(supabase: SupabaseClient, id: number, completed: unknown, password: unknown) {
  if (!Number.isSafeInteger(id) || id <= 0 || typeof completed !== "boolean") {
    return { status: 400, body: { error: "완료처리 요청을 확인해 주세요." } };
  }
  const { data, error } = await supabase.from("admin_settings").select("setting_value").eq("setting_key", SETTING_KEY).maybeSingle();
  if (error) throw error;
  if (!isCompletionPassword(data?.setting_value)) {
    return { status: 403, body: { error: "관리자가 가정통신문 완료처리 암호를 먼저 설정해야 합니다." } };
  }
  if (!isCompletionPassword(password) || !timingSafeEqual(Buffer.from(password), Buffer.from(data.setting_value))) {
    return { status: 403, body: { error: "암호가 올바르지 않습니다." } };
  }
  const { data: updated, error: updateError } = await supabase.from("home_letters")
    .update({ is_completed: completed, completed_at: completed ? new Date().toISOString() : null })
    .eq("id", id).select("id").maybeSingle();
  if (updateError) throw updateError;
  if (!updated) return { status: 404, body: { error: "해당 가정통신문을 찾을 수 없습니다." } };
  return { status: 200, body: { success: true } };
}
