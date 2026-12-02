import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, CheckCircle2, CheckSquare, ChevronLeft, ChevronRight, Download, FileText, Plus, Printer, Square, Trash2, X } from 'lucide-react';

const PAGE_SIZE = 15;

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
  print_grades?: string; // "전학년" | "1학년,3학년" | "1학년,기타: 내용" | ""
  has_survey: boolean;
  publisher: string;
  is_completed?: boolean;
  completed_at?: string | null;
  created_at?: string;
};

type FormState = {
  id?: number;
  issue_date: string;
  title: string;
  print_grades: string[];
  print_other: string | null; // 종이인쇄 '기타' 내용 (null = 기타 미체크)
  has_survey: boolean | null;
  publisher: string;
};

const PRINT_GRADE_OPTIONS = ['전학년', '1학년', '2학년', '3학년'];
// 저장 형식: "1학년,3학년" 뒤에 기타가 있으면 ",기타: 내용" (기타 내용에는 쉼표가 들어갈 수 있어 맨 뒤에 둠)
const splitPrintGrades = (value?: string): { grades: string[]; other: string | null } => {
  if (!value) return { grades: [], other: null };
  const idx = value.indexOf('기타:');
  const head = idx >= 0 ? value.slice(0, idx) : value;
  return {
    grades: head.split(',').map((g) => g.trim()).filter(Boolean),
    other: idx >= 0 ? value.slice(idx + 3).trim() : null,
  };
};
const formatPrintGrades = (value?: string) => {
  const { grades, other } = splitPrintGrades(value);
  const parts = other !== null ? [...grades, `기타(${other})`] : grades;
  return parts.length > 0 ? parts.join(', ') : '-';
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

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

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

  // 진행 중 / 완료된 가정통신문 목록 전환 + 15개씩 페이지
  const [listMode, setListMode] = useState<'active' | 'completed'>('active');
  const [page, setPage] = useState(1);
  const [completingId, setCompletingId] = useState<number | null>(null);
  const [completionRequest, setCompletionRequest] = useState<{ item: LetterEntry; completed: boolean } | null>(null);
  const [completionPassword, setCompletionPassword] = useState('');
  const [completionError, setCompletionError] = useState('');
  const activeItems = useMemo(() => sortedItems.filter((x) => !x.is_completed), [sortedItems]);
  const completedItems = useMemo(() => sortedItems.filter((x) => x.is_completed), [sortedItems]);
  const listItems = listMode === 'active' ? activeItems : completedItems;
  const totalPages = Math.max(1, Math.ceil(listItems.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedItems = listItems.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const switchMode = (mode: 'active' | 'completed') => {
    setListMode(mode);
    setPage(1);
  };

  const handleToggleComplete = (item: LetterEntry, completed: boolean) => {
    setCompletionPassword('');
    setCompletionError('');
    setCompletionRequest({ item, completed });
  };

  const submitCompletion = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!completionRequest || completingId !== null) return;
    if (!/^[0-9]{3}$/.test(completionPassword)) {
      setCompletionError('암호는 숫자 3자리로 입력해 주세요.');
      return;
    }
    const { item, completed } = completionRequest;
    setCompletingId(item.id);
    setCompletionError('');
    try {
      const status = await fetch('/api/letters/completion-password/status', { cache: 'no-store' });
      if (!status.ok || (await status.json()).passwordProtectedCompletion !== true) {
        setCompletionError('서버의 완료처리 암호 기능을 사용할 수 없습니다. 관리자에게 문의해 주세요.');
        return;
      }
      const res = await fetch(`/api/letters/${item.id}/complete`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ completed, password: completionPassword }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setCompletionError(body.error || `처리 실패: HTTP ${res.status}`);
        return;
      }
      setCompletionRequest(null);
      setCompletionPassword('');
      await fetchItems();
    } catch (err) {
      console.error('Failed to toggle letter completion', err);
      setCompletionError('처리 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.');
    } finally {
      setCompletingId(null);
    }
  };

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

  const openNew = () => setForm({ issue_date: todayString(), title: '', print_grades: [], print_other: null, has_survey: null, publisher: '' });
  const openEdit = (item: LetterEntry) => {
    const { grades, other } = splitPrintGrades(item.print_grades);
    setForm({
      id: item.id,
      issue_date: item.issue_date,
      title: item.title,
      print_grades: grades,
      print_other: other,
      has_survey: item.has_survey,
      publisher: item.publisher,
    });
  };

  // 종이 인쇄 학년 체크: '전학년'을 고르면 나머지는 해제·비활성화
  const togglePrintGrade = (grade: string, checked: boolean) => {
    if (!form) return;
    if (grade === '전학년') {
      setForm({ ...form, print_grades: checked ? ['전학년'] : [] });
      return;
    }
    const next = checked
      ? [...form.print_grades.filter((g) => g !== '전학년'), grade]
      : form.print_grades.filter((g) => g !== grade);
    setForm({ ...form, print_grades: PRINT_GRADE_OPTIONS.filter((g) => next.includes(g)) });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!form.issue_date) return alert('발행일을 선택해 주세요.');
    if (!form.title.trim()) return alert('제목을 입력해 주세요.');
    if (form.print_other !== null && !form.print_other.trim()) return alert('종이인쇄 기타 내용을 입력해 주세요.');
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
          print_grades: form.print_grades,
          print_other: form.print_other === null ? null : form.print_other.trim(),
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
        '설문 유/무': r.has_survey ? '유' : '무',
        '종이 인쇄': r.print_grades ? formatPrintGrades(r.print_grades) : '',
        발행인: r.publisher,
        완료여부: r.is_completed ? '완료' : '진행 중',
      }));
      const worksheet = XLSX.utils.json_to_sheet(rows);
      worksheet['!cols'] = [{ wch: 8 }, { wch: 10 }, { wch: 16 }, { wch: 60 }, { wch: 10 }, { wch: 18 }, { wch: 12 }, { wch: 10 }];
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, '가정통신문');
      XLSX.writeFile(workbook, `가정통신문_${todayString().replace(/-/g, '')}.xlsx`);
    } catch (err) {
      console.error('Failed to export letters', err);
      alert('엑셀 저장 중 오류가 발생했습니다.');
    }
  };

  // 출력하기: 발행일 기준 기간 안의 가정통신문 (완료 포함, 발행일·번호 순)
  const [isPrintOpen, setIsPrintOpen] = useState(false);
  const [printStart, setPrintStart] = useState('');
  const [printEnd, setPrintEnd] = useState('');
  const [isPrinting, setIsPrinting] = useState(false);

  const openPrint = () => {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    setPrintStart(`${first.getFullYear()}-${pad(first.getMonth() + 1)}-${pad(first.getDate())}`);
    setPrintEnd(`${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(last.getDate())}`);
    setIsPrintOpen(true);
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
      const rows = items
        .filter((r) => r.issue_date >= printStart && r.issue_date <= printEnd)
        .sort((a, b) => (a.issue_date === b.issue_date ? a.letter_no - b.letter_no : a.issue_date.localeCompare(b.issue_date)));

      const rowsHtml = rows.length
        ? rows
            .map(
              (r, i) => `
            <tr>
              <td class="c">${i + 1}</td>
              <td class="c">${r.school_year}</td>
              <td class="c">${escapeHtml(formatNo(r.letter_no))}</td>
              <td class="nowrap">${escapeHtml(formatDate(r.issue_date))}</td>
              <td class="pre">${escapeHtml(r.title)}</td>
              <td class="c">${r.has_survey ? '유' : '무'}</td>
              <td>${escapeHtml(r.print_grades ? formatPrintGrades(r.print_grades) : '-')}</td>
              <td>${escapeHtml(r.publisher)}</td>
              <td class="c">${r.is_completed ? '완료' : ''}</td>
            </tr>`,
            )
            .join('')
        : '<tr><td colspan="9" class="c empty">해당 기간에 등록된 가정통신문이 없습니다.</td></tr>';

      const html = `<!DOCTYPE html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <title>가정통신문 출력</title>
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
    <h1>가정통신문 등록 현황</h1>
    <p>기간: ${escapeHtml(formatDate(printStart))} ~ ${escapeHtml(formatDate(printEnd))} · 총 ${rows.length}건 · 출력일: ${escapeHtml(formatDate(todayString()))}</p>
    <table>
      <thead>
        <tr>
          <th style="width:5%">순번</th>
          <th style="width:7%">학년도</th>
          <th style="width:8%">번호</th>
          <th style="width:12%">발행일</th>
          <th style="width:34%">제목</th>
          <th style="width:7%">설문</th>
          <th style="width:12%">종이 인쇄</th>
          <th style="width:9%">발행인</th>
          <th style="width:6%">완료</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </body>
</html>`;
      printWindow.document.open();
      printWindow.document.write(html);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        printWindow.print();
      }, 300);
      setIsPrintOpen(false);
    } catch (err) {
      console.error('Failed to print letters', err);
      printWindow.close();
      alert('출력 중 오류가 발생했습니다.');
    } finally {
      setIsPrinting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-0 py-2 md:px-4 md:py-8">
      <div className="bg-white rounded-3xl shadow-xl border border-[#e2e8f0] overflow-hidden">
        <div className="bg-[#0f172a] p-4 md:p-6 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="bg-blue-500/20 p-2 rounded-xl">
              <FileText size={24} className="text-blue-400" />
            </div>
            <div>
              <h2 className="text-xl font-bold whitespace-nowrap">
                {listMode === 'active' ? '가정통신문 등록 현황' : '완료된 가정통신문'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {listMode === 'active'
                  ? '항목을 누르면 수정하거나 삭제할 수 있습니다.'
                  : '완료처리된 가정통신문입니다. 체크를 풀면 등록 현황으로 돌아갑니다.'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors">
            <X size={24} />
          </button>
        </div>

        <p className="md:hidden px-4 pt-3 text-xs text-slate-400">← 표를 옆으로 밀면 다른 항목도 볼 수 있습니다.</p>
        <div className="overflow-x-auto">
          {isLoading ? (
            <p className="px-6 py-12 text-center text-slate-400">불러오는 중...</p>
          ) : loadError ? (
            <p className="px-6 py-12 text-center text-red-500">목록을 불러오지 못했습니다: {loadError}</p>
          ) : listItems.length === 0 ? (
            <p className="px-6 py-12 text-center text-slate-400 italic">
              {listMode === 'active' ? '등록된 가정통신문이 없습니다.' : '완료된 가정통신문이 없습니다.'}
            </p>
          ) : (
            <table className="w-full text-left border-collapse table-fixed max-md:min-w-[1060px]">
              <thead className="sticky top-0 z-10">
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="w-[100px] px-5 py-3 text-xs font-bold text-slate-500 text-center">학년도</th>
                  <th className="w-[100px] px-3 py-3 text-xs font-bold text-slate-500 text-center">번호(3자리)</th>
                  <th className="w-[150px] px-3 py-3 text-xs font-bold text-slate-500">발행일</th>
                  <th className="px-3 py-3 text-xs font-bold text-slate-500">제목</th>
                  <th className="w-[100px] px-3 py-3 text-xs font-bold text-slate-500 text-center">설문 유/무</th>
                  <th className="w-[150px] px-3 py-3 text-xs font-bold text-slate-500 text-center">종이 인쇄</th>
                  <th className="w-[110px] px-3 py-3 text-xs font-bold text-slate-500">발행인</th>
                  <th className="w-[130px] px-4 py-3 text-xs font-bold text-slate-500 text-center">
                    완료처리
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedItems.map((item) => (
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
                    <td className="px-3 py-3 text-sm text-center truncate" title={item.print_grades ? formatPrintGrades(item.print_grades) : undefined}>
                      {item.print_grades ? (
                        <span className="text-[#1d4ed8] font-semibold">{formatPrintGrades(item.print_grades)}</span>
                      ) : (
                        <span className="text-slate-300">-</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-sm truncate">{item.publisher}</td>
                    <td className="px-4 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                      {/* 체크하면 완료된 가정통신문으로, 체크를 풀면 등록 현황으로 */}
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={Boolean(item.is_completed)}
                        onClick={() => handleToggleComplete(item, !item.is_completed)}
                        disabled={completingId === item.id}
                        title={item.is_completed ? '체크를 풀면 등록 현황으로 돌아갑니다' : '체크하면 완료된 가정통신문으로 이동합니다'}
                        className={`p-1 rounded-md transition-colors disabled:opacity-40 ${
                          item.is_completed ? 'text-green-600 hover:bg-green-50' : 'text-slate-300 hover:text-slate-400 hover:bg-slate-100'
                        }`}
                      >
                        {item.is_completed ? <CheckSquare size={22} /> : <Square size={22} />}
                      </button>
                    </td>
                  </tr>
                ))}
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
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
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
          {listMode === 'active' ? (
            <>
              <button
                onClick={openNew}
                className="bg-[#3b82f6] text-white px-8 py-3 rounded-xl font-bold hover:bg-[#2563eb] transition-all shadow-lg shadow-blue-100 flex items-center gap-2"
              >
                <Plus size={20} />
                가정통신문 등록
              </button>
              <button
                onClick={() => switchMode('completed')}
                className="bg-white text-[#0f172a] px-6 py-3 rounded-xl font-bold border border-slate-300 hover:bg-slate-100 transition-all flex items-center gap-2"
              >
                <CheckCircle2 size={18} className="text-emerald-600" />
                완료된 가정통신문
                <span className="ml-0.5 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs">{completedItems.length}</span>
              </button>
            </>
          ) : (
            <button
              onClick={() => switchMode('active')}
              className="bg-[#0f172a] text-white px-8 py-3 rounded-xl font-bold hover:bg-[#1e293b] transition-all shadow-lg flex items-center gap-2"
            >
              <ArrowLeft size={18} />
              등록 현황으로
              <span className="ml-0.5 px-2 py-0.5 rounded-full bg-white/15 text-xs">{activeItems.length}</span>
            </button>
          )}
          <button
            onClick={openPrint}
            className="bg-white text-[#0f172a] px-6 py-3 rounded-xl font-bold border border-slate-300 hover:bg-slate-100 transition-all flex items-center gap-2"
          >
            <Printer size={18} />
            출력하기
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
                  <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
                    <Printer size={20} />
                  </div>
                  <h3 className="text-xl font-bold text-[#0f172a]">가정통신문 출력</h3>
                </div>
                <button onClick={() => setIsPrintOpen(false)} className="text-[#94a3b8] hover:text-[#1e293b]">
                  <X size={24} />
                </button>
              </div>
              <div className="p-6 space-y-5">
                <p className="text-sm text-slate-500">발행일 기준으로 기간 안의 모든 가정통신문을 출력합니다. (완료된 가정통신문 포함)</p>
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
                  <button
                    onClick={handlePrint}
                    disabled={isPrinting}
                    className="flex-1 px-6 py-3 rounded-xl font-bold bg-[#0f172a] text-white hover:bg-[#1e293b] disabled:bg-slate-400 transition-colors flex items-center justify-center gap-2"
                  >
                    <Printer size={18} />
                    {isPrinting ? '준비 중...' : '출력하기'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {completionRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <form role="dialog" aria-modal="true" aria-labelledby="completion-password-title" onSubmit={submitCompletion} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <h3 id="completion-password-title" className="text-lg font-bold text-[#0f172a]">담당자만 처리할 수 있습니다. 암호를 입력하세요</h3>
            <p className="text-sm text-slate-500">{completionRequest.item.title} · {completionRequest.completed ? '완료처리' : '완료 취소'}</p>
            <label htmlFor="completion-password" className={labelClass}>암호 (숫자 3자리)</label>
            <input id="completion-password" type="password" inputMode="numeric" autoComplete="off" autoFocus maxLength={3}
              value={completionPassword} onChange={(e) => setCompletionPassword(e.target.value.replace(/[^0-9]/g, ''))} className={inputClass} />
            {completionError && <p role="alert" className="text-sm text-red-600">{completionError}</p>}
            <div className="flex gap-3">
              <button type="button" disabled={completingId !== null} onClick={() => { setCompletionRequest(null); setCompletionPassword(''); }} className="flex-1 rounded-xl border border-slate-300 px-4 py-3 font-bold">취소</button>
              <button type="submit" disabled={completingId !== null} className="flex-1 rounded-xl bg-blue-500 px-4 py-3 font-bold text-white disabled:opacity-50">{completingId !== null ? '처리 중...' : '확인'}</button>
            </div>
          </form>
        </div>
      )}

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
                  <label className={labelClass}>종이인쇄(필요시만 체크. 기본적으로 웹 알리미로 발송)</label>
                  <p className="text-xs text-slate-400">종이로 인쇄가 필요한 학년을 모두 고르세요. (전학년을 고르면 나머지 학년은 선택할 수 없습니다. 학년 외에 인쇄가 필요하면 '기타'에 내용을 적어 주세요)</p>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {PRINT_GRADE_OPTIONS.map((grade) => {
                      const checked = form.print_grades.includes(grade);
                      const disabled = grade !== '전학년' && form.print_grades.includes('전학년');
                      return (
                        <label
                          key={grade}
                          className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl border transition-colors ${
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
                            onChange={(e) => togglePrintGrade(grade, e.target.checked)}
                            className="accent-[#3b82f6] w-4 h-4"
                          />
                          {grade}
                        </label>
                      );
                    })}
                    <label
                      className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl border transition-colors cursor-pointer ${
                        form.print_other !== null
                          ? 'border-[#3b82f6] bg-blue-50 text-[#1d4ed8] font-bold'
                          : 'border-[#e2e8f0] hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={form.print_other !== null}
                        onChange={(e) => setForm({ ...form, print_other: e.target.checked ? '' : null })}
                        className="accent-[#3b82f6] w-4 h-4"
                      />
                      기타
                    </label>
                  </div>
                  <input
                    type="text"
                    value={form.print_other ?? ''}
                    onChange={(e) => setForm({ ...form, print_other: e.target.value })}
                    disabled={form.print_other === null}
                    placeholder={form.print_other === null ? "'기타'를 체크하면 입력할 수 있습니다" : '종이인쇄가 필요한 대상이나 내용을 입력하세요 (예: 학부모회 임원 10부)'}
                    maxLength={100}
                    className={`${inputClass} disabled:bg-slate-50 disabled:text-slate-300 disabled:cursor-not-allowed`}
                  />
                </div>

                <div className="space-y-2">
                  <label className={labelClass}>설문 유/무 <Required /></label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { value: false, label: '무' },
                      { value: true, label: '유' },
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

export const LetterCompletionPasswordSetting: React.FC<{ adminToken: string }> = ({ adminToken }) => {
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!/^[0-9]{3}$/.test(password)) {
      alert('암호는 숫자 3자리로 입력해 주세요.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/admin-settings/letter-completion-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert('저장 실패: ' + (body.error || `HTTP ${res.status}`));
        return;
      }
      setPassword('');
      alert('가정통신문 완료처리 암호를 저장했습니다.');
    } catch (error) {
      console.error('Failed to save letter completion password', error);
      alert('저장 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] overflow-hidden">
      <div className="px-6 py-[11.5px] border-b border-[#e2e8f0] bg-[#f8fafc]">
        <h2 className="text-xl font-bold text-[#0f172a]">가정통신문 완료처리 암호</h2>
      </div>
      <div className="p-6 space-y-4">
        <p className="text-sm text-[#64748b]">완료처리와 완료 취소 시 매번 입력할 숫자 3자리 암호를 설정합니다.</p>
        <label htmlFor="letter-completion-setting" className={labelClass}>새 암호 (숫자 3자리)</label>
        <input id="letter-completion-setting" type="password" inputMode="numeric" autoComplete="new-password" maxLength={3}
          value={password} onChange={(e) => setPassword(e.target.value.replace(/[^0-9]/g, ''))} className={inputClass} />
        <button type="submit" disabled={saving} className="w-full rounded-xl bg-[#3b82f6] px-6 py-3 font-bold text-white disabled:opacity-50">
          {saving ? '저장 중...' : '완료처리 암호 저장'}
        </button>
      </div>
    </form>
  );
};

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
      <div className="px-6 py-[9.5px] border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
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
