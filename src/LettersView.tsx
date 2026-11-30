import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Download, FileText, Plus, Trash2, X } from 'lucide-react';

/**
 * 가정통신문 등록
 * - 학년도: 발행일의 연도로 자동
 * - 번호: 해당 학년도의 마지막 번호 + 1 (서버에서 확정)
 */

export type LetterEntry = {
  id: number;
  school_year: number;
  letter_no: number;
  issue_date: string;
  title: string;
  has_survey: boolean;
  publisher: string;
  created_at?: string;
};

type FormState = {
  id?: number;
  issue_date: string;
  title: string;
  has_survey: boolean | null;
  publisher: string;
};

const pad = (n: number) => String(n).padStart(2, '0');
const todayString = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const formatNo = (n: number) => String(n).padStart(3, '0');
const yearOf = (date: string) => (/^\d{4}-/.test(date) ? Number(date.slice(0, 4)) : null);

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const formatDate = (value: string) => {
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime()) ? value : `${value.replace(/-/g, '.')}(${WEEKDAYS[d.getDay()]})`;
};

const inputClass =
  'w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] focus:border-transparent outline-none bg-white';
const labelClass = 'text-sm font-bold text-[#334155] flex items-center gap-1';
const Required = () => <span className="text-red-500">*</span>;

type Props = { onClose: () => void };

const LettersView: React.FC<Props> = ({ onClose }) => {
  const [items, setItems] = useState<LetterEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState<FormState | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchItems = async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/letters');
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setLoadError((body && body.error) || `HTTP ${res.status}`);
        return;
      }
      setItems(Array.isArray(body) ? body : []);
    } catch (err) {
      console.error('Failed to fetch letters', err);
      setLoadError('네트워크 오류');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchItems();
  }, []);

  // 학년도 최신순, 같은 학년도는 번호 순
  const sortedItems = useMemo(
    () => [...items].sort((a, b) => (a.school_year === b.school_year ? a.letter_no - b.letter_no : b.school_year - a.school_year)),
    [items],
  );

  const editingItem = form?.id ? items.find((x) => x.id === form.id) : undefined;
  const formYear = form ? yearOf(form.issue_date) : null;

  // 화면에 미리 보여줄 번호 (서버 계산: 마지막 번호+1 과 관리자 시작번호 중 큰 값, 저장 시 확정)
  const [serverNextNo, setServerNextNo] = useState<number | null>(null);
  const keepsNumber = Boolean(editingItem && editingItem.school_year === formYear);
  useEffect(() => {
    if (!form || !formYear || keepsNumber) {
      setServerNextNo(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/letters/next-no?year=${formYear}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!cancelled) setServerNextNo(body && Number.isInteger(body.next_no) ? body.next_no : null);
      })
      .catch(() => !cancelled && setServerNextNo(null));
    return () => {
      cancelled = true;
    };
  }, [form !== null, formYear, keepsNumber, items]);
  const previewNo = keepsNumber && editingItem ? editingItem.letter_no : serverNextNo;

  const openNew = () => setForm({ issue_date: todayString(), title: '', has_survey: null, publisher: '' });
  const openEdit = (item: LetterEntry) =>
    setForm({ id: item.id, issue_date: item.issue_date, title: item.title, has_survey: item.has_survey, publisher: item.publisher });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!form.issue_date) return alert('발행일을 선택해 주세요.');
    if (!form.title.trim()) return alert('제목을 입력해 주세요.');
    if (form.has_survey === null) return alert('설문 유/무를 선택해 주세요.');
    if (!form.publisher.trim()) return alert('발행인을 입력해 주세요.');

    setIsSaving(true);
    try {
      const res = await fetch('/api/letters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: form.id,
          issue_date: form.issue_date,
          title: form.title.trim(),
          has_survey: form.has_survey,
          publisher: form.publisher.trim(),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert('저장 실패: ' + (body.error || `HTTP ${res.status}`));
        return;
      }
      setForm(null);
      fetchItems();
    } catch (err) {
      console.error('Failed to save letter', err);
      alert('저장 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!form?.id || !editingItem) return;
    if (!window.confirm(`${editingItem.school_year}년 ${formatNo(editingItem.letter_no)}번 가정통신문을 삭제하시겠습니까?`)) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/letters/${form.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert('삭제 실패: ' + (body.error || `HTTP ${res.status}`));
        return;
      }
      setForm(null);
      fetchItems();
    } catch (err) {
      console.error('Failed to delete letter', err);
      alert('삭제 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportExcel = async () => {
    if (sortedItems.length === 0) {
      alert('저장할 가정통신문 내역이 없습니다.');
      return;
    }
    try {
      const XLSX = await import('xlsx');
      const rows = sortedItems.map((r) => ({
        학년도: r.school_year,
        '번호(3자리)': formatNo(r.letter_no),
        발행일: formatDate(r.issue_date),
        제목: r.title,
        '설문유/무': r.has_survey ? '유' : '무',
        발행인: r.publisher,
      }));
      const worksheet = XLSX.utils.json_to_sheet(rows);
      worksheet['!cols'] = [{ wch: 8 }, { wch: 10 }, { wch: 16 }, { wch: 60 }, { wch: 10 }, { wch: 12 }];
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, '가정통신문');
      XLSX.writeFile(workbook, `가정통신문_${todayString().replace(/-/g, '')}.xlsx`);
    } catch (err) {
      console.error('Failed to export letters', err);
      alert('엑셀 저장 중 오류가 발생했습니다.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="bg-white rounded-3xl shadow-xl border border-[#e2e8f0] overflow-hidden">
        <div className="bg-[#0f172a] p-6 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-blue-500/20 p-2 rounded-xl">
              <FileText size={24} className="text-blue-400" />
            </div>
            <div>
              <h2 className="text-xl font-bold whitespace-nowrap">가정통신문 등록 현황</h2>
              <p className="text-xs text-slate-400 mt-1">항목을 누르면 수정하거나 삭제할 수 있습니다.</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors">
            <X size={24} />
          </button>
        </div>

        <div className="max-h-[620px] overflow-y-auto">
          {isLoading ? (
            <p className="px-6 py-12 text-center text-slate-400">불러오는 중...</p>
          ) : loadError ? (
            <p className="px-6 py-12 text-center text-red-500">목록을 불러오지 못했습니다: {loadError}</p>
          ) : sortedItems.length === 0 ? (
            <p className="px-6 py-12 text-center text-slate-400 italic">등록된 가정통신문이 없습니다.</p>
          ) : (
            <table className="w-full text-left border-collapse table-fixed">
              <thead className="sticky top-0 z-10">
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="w-[100px] px-5 py-3 text-xs font-bold text-slate-500 text-center">학년도</th>
                  <th className="w-[100px] px-3 py-3 text-xs font-bold text-slate-500 text-center">번호(3자리)</th>
                  <th className="w-[150px] px-3 py-3 text-xs font-bold text-slate-500">발행일</th>
                  <th className="px-3 py-3 text-xs font-bold text-slate-500">제목</th>
                  <th className="w-[100px] px-3 py-3 text-xs font-bold text-slate-500 text-center">설문유/무</th>
                  <th className="w-[120px] px-5 py-3 text-xs font-bold text-slate-500">발행인</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedItems.map((item) => (
                  <tr key={item.id} onClick={() => openEdit(item)} className="cursor-pointer hover:bg-blue-50/60 transition-colors text-slate-700">
                    <td className="px-5 py-3 text-sm text-center">{item.school_year}</td>
                    <td className="px-3 py-3 text-sm text-center font-bold text-[#0f172a] tabular-nums">{formatNo(item.letter_no)}</td>
                    <td className="px-3 py-3 text-sm whitespace-nowrap">{formatDate(item.issue_date)}</td>
                    <td className="px-3 py-3 text-sm font-semibold text-slate-900 truncate">{item.title}</td>
                    <td className="px-3 py-3 text-center">
                      <span
                        className={`inline-block min-w-[32px] px-2 py-0.5 rounded-md text-xs font-bold ${
                          item.has_survey ? 'bg-blue-50 text-[#1d4ed8]' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {item.has_survey ? '유' : '무'}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-sm truncate">{item.publisher}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="p-6 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-center gap-3">
          <button
            onClick={openNew}
            className="bg-[#3b82f6] text-white px-8 py-3 rounded-xl font-bold hover:bg-[#2563eb] transition-all shadow-lg shadow-blue-100 flex items-center gap-2"
          >
            <Plus size={20} />
            가정통신문 등록
          </button>
          <button
            onClick={handleExportExcel}
            className="bg-emerald-600 text-white px-6 py-3 rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 flex items-center gap-2"
          >
            <Download size={18} />
            엑셀 저장
          </button>
        </div>
      </div>

      {/* 등록 / 수정 */}
      <AnimatePresence>
        {form && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl border border-[#e2e8f0] w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden"
            >
              <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc] shrink-0">
                <div className="flex items-center gap-3">
                  <div className="bg-blue-50 p-2 rounded-xl text-blue-600">
                    <FileText size={20} />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-[#0f172a]">{form.id ? '가정통신문 수정' : '가정통신문 등록'}</h3>
                    <p className="text-xs text-slate-500 mt-0.5"><Required /> 표시는 필수 항목입니다.</p>
                  </div>
                </div>
                <button onClick={() => setForm(null)} className="text-[#94a3b8] hover:text-[#1e293b]">
                  <X size={24} />
                </button>
              </div>

              <form onSubmit={handleSave} className="p-6 space-y-6 overflow-y-auto">
                {/* 자동 항목 */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-slate-50 border border-[#e2e8f0] px-4 py-3">
                    <p className="text-xs font-bold text-slate-500">학년도 (자동)</p>
                    <p className="mt-1 text-2xl font-black text-[#0f172a]">{formYear ?? '-'}</p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 border border-[#e2e8f0] px-4 py-3">
                    <p className="text-xs font-bold text-slate-500">번호 (자동)</p>
                    <p className="mt-1 text-2xl font-black text-[#0f172a] tabular-nums">{previewNo ? formatNo(previewNo) : '-'}</p>
                  </div>
                </div>
                {!editingItem || editingItem.school_year !== formYear ? (
                  <p className="-mt-3 text-xs text-slate-400">※ 번호는 저장할 때 확정됩니다. (그 사이 다른 분이 등록하면 다음 번호가 부여됩니다)</p>
                ) : null}

                <div className="space-y-2">
                  <label className={labelClass}>발행일 <Required /></label>
                  <input
                    type="date"
                    value={form.issue_date}
                    onChange={(e) => setForm({ ...form, issue_date: e.target.value })}
                    className={inputClass}
                  />
                  {form.issue_date && <p className="text-xs text-slate-500">선택한 날짜: {formatDate(form.issue_date)}</p>}
                </div>

                <div className="space-y-2">
                  <label className={labelClass}>제목 <Required /></label>
                  <input
                    type="text"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="가정통신문 제목을 입력하세요"
                    maxLength={300}
                    className={inputClass}
                  />
                </div>

                <div className="space-y-2">
                  <label className={labelClass}>설문 유/무 <Required /></label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { value: true, label: '유' },
                      { value: false, label: '무' },
                    ].map((opt) => (
                      <label
                        key={opt.label}
                        className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl border cursor-pointer transition-colors ${
                          form.has_survey === opt.value ? 'border-[#3b82f6] bg-blue-50 text-[#1d4ed8] font-bold' : 'border-[#e2e8f0] hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name="letter-survey"
                          checked={form.has_survey === opt.value}
                          onChange={() => setForm({ ...form, has_survey: opt.value })}
                          className="accent-[#3b82f6]"
                        />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className={labelClass}>발행인 <Required /></label>
                  <input
                    type="text"
                    value={form.publisher}
                    onChange={(e) => setForm({ ...form, publisher: e.target.value })}
                    placeholder="이름 입력"
                    maxLength={50}
                    className={inputClass}
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setForm(null)}
                    className="flex-1 px-6 py-3 rounded-xl font-bold border border-[#e2e8f0] text-[#64748b] hover:bg-[#f8fafc] transition-colors"
                  >
                    취소
                  </button>
                  {form.id && (
                    <button
                      type="button"
                      onClick={handleDelete}
                      disabled={isDeleting || isSaving}
                      className="flex-1 px-6 py-3 rounded-xl font-bold bg-red-500 text-white hover:bg-red-600 disabled:bg-red-300 transition-colors flex items-center justify-center gap-2"
                    >
                      <Trash2 size={18} />
                      {isDeleting ? '삭제 중...' : '삭제'}
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={isSaving || isDeleting}
                    className="flex-1 px-6 py-3 rounded-xl font-bold bg-[#3b82f6] text-white hover:bg-[#2563eb] disabled:bg-blue-300 transition-colors shadow-lg shadow-blue-100"
                  >
                    {isSaving ? '저장 중...' : form.id ? '수정 저장' : '등록'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default LettersView;

/** 관리자 화면: 학년도별 가정통신문 넘버링 시작번호 설정 */
export const LetterNumberSetting: React.FC<{ adminToken: string }> = ({ adminToken }) => {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [startNo, setStartNo] = useState('');
  const [status, setStatus] = useState<{ start_no: number; next_no: number } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const loadStatus = async (targetYear: number) => {
    try {
      const res = await fetch(`/api/letters/next-no?year=${targetYear}`);
      if (!res.ok) return setStatus(null);
      const body = await res.json();
      setStatus({ start_no: body.start_no, next_no: body.next_no });
      setStartNo(String(body.start_no));
    } catch {
      setStatus(null);
    }
  };

  useEffect(() => {
    if (year >= 2000 && year <= 2100) loadStatus(year);
  }, [year]);

  const handleSave = async () => {
    const n = Number(startNo);
    if (!Number.isInteger(n) || n < 1 || n > 999) return alert('시작번호는 1~999 사이의 숫자로 입력해 주세요.');
    setIsSaving(true);
    try {
      const res = await fetch('/api/admin-settings/letter-start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ year, start_no: n }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert('저장 실패: ' + (body.error || `HTTP ${res.status}`) + (res.status === 403 ? '\n(로그인이 만료되었을 수 있습니다. 다시 로그인해 주세요.)' : ''));
        return;
      }
      await loadStatus(year);
      alert(`${year}학년도 가정통신문 시작번호를 ${formatNo(n)}(으)로 저장했습니다.`);
    } catch {
      alert('저장 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.');
    } finally {
      setIsSaving(false);
    }
  };

  // 다음 번호가 시작번호보다 크면 '마지막 등록 번호 + 1'로 정해진 것 → 마지막 번호 = next_no - 1
  const lastRegisteredNo = status && status.next_no > status.start_no ? status.next_no - 1 : null;
  const willSkipStart = lastRegisteredNo !== null && Number(startNo) > 0 && lastRegisteredNo >= Number(startNo);

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] overflow-hidden">
      <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
        <div className="flex items-center gap-3">
          <div className="bg-blue-50 p-2 rounded-lg border border-blue-200">
            <FileText size={20} className="text-blue-600" />
          </div>
          <h2 className="text-xl font-bold text-[#0f172a]">가정통신문 넘버링 시작번호</h2>
        </div>
      </div>
      <div className="p-6 space-y-4">
        <p className="text-[#64748b] text-sm">
          학년도별로 가정통신문 번호를 몇 번부터 시작할지 정합니다. 이미 그보다 큰 번호가 등록되어 있으면 그 다음 번호부터 이어집니다.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-[#64748b] mb-2">학년도</label>
            <input
              type="number"
              value={year}
              min={2000}
              max={2100}
              onChange={(e) => setYear(Number(e.target.value))}
              className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#64748b] mb-2">시작번호</label>
            <input
              type="number"
              value={startNo}
              min={1}
              max={999}
              onChange={(e) => setStartNo(e.target.value)}
              placeholder="예: 1"
              className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none"
            />
          </div>
        </div>
        {status && (
          <p className="text-sm text-[#475569]">
            현재 {year}학년도 설정: 시작번호 <b>{formatNo(status.start_no)}</b> · 다음 등록 번호 <b className="text-[#1d4ed8]">{formatNo(status.next_no)}</b>
          </p>
        )}
        {willSkipStart && (
          <p className="text-xs text-amber-700">※ 이미 {formatNo(lastRegisteredNo || 0)}번까지 등록되어 있어, 저장해도 다음 번호는 {formatNo((lastRegisteredNo || 0) + 1)}부터입니다.</p>
        )}
        <button
          onClick={handleSave}
          disabled={isSaving}
          className={`w-full flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold transition-all shadow-lg ${
            isSaving ? 'bg-blue-500 text-white scale-95' : 'bg-[#3b82f6] text-white hover:bg-[#2563eb] shadow-blue-100'
          }`}
        >
          {isSaving ? '저장 중...' : '시작번호 저장'}
        </button>
      </div>
    </div>
  );
};
