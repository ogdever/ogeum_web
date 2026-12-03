/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import PasswordGuard from './PasswordGuard';
import { RichTextEditor, RichContent, contentToHtml } from './richText';
import BroadcastView from './BroadcastView';
import TimetableView from './TimetableView';
import LettersView, { LetterNumberSetting, LetterCompletionPasswordSetting } from './LettersView';
import AdminScheduleExport from './AdminScheduleExport';
import AdminRangeDelete from './AdminRangeDelete';
import { 
  ChevronLeft, 
  ChevronRight, 
  Lock, 
  Save, 
  Edit3, 
  X,
  Calendar as CalendarIcon,
  Clock,
  Settings,
  LogOut,
  Plus,
  Trash2,
  Paperclip,
  FileText,
  Download,
  Printer,
  School,
  CheckCircle2,
  CheckSquare,
  Square,
  ArrowLeft,
  MapPin,
  User,
  Users,
  Wrench,
  MessageSquare
} from 'lucide-react';

interface ScheduleEntry {
  id?: number;
  date: string;
  dept_code: string;
  dept_name: string;
  content: string;
  file_name?: string;
  file_path?: string;
  file_data?: string;
  attachments?: AttachmentItem[];
}

interface AttachmentItem {
  file_name: string;
  file_data: string;
  file_mime?: string;
  file_path?: string;
  /** 아직 업로드하지 않은 새 파일 (저장 시 Storage로 직접 업로드) */
  file?: File;
}

const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;

interface RepairEntry {
  id?: number;
  date: string;
  content: string;
  location: string;
  applicant: string;
  is_completed: boolean;
  repairer_note?: string;
}

interface Department {
  code: string;
  name: string;
}

const formatDate = (date: Date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const STUDENT_COUNT_DEPT_CODE = '015';

// 로고 옆 달리는 캐릭터: 홈 화면에 들어올 때마다(새로고침, 다른 메뉴→홈, 홈에서 홈/로고 다시 누름) 1회 재생.
// GIF 자체가 1회 재생 파일이라 끝나면 마지막 장면에서 멈춘다.
// 매번 새 주소(object URL)로 바꿔 처음부터 다시 재생시키되, 파일은 한 번만 내려받는다.
let runGifBlobPromise: Promise<Blob> | null = null;

export default function App() {
  const [isEntryUnlocked, setIsEntryUnlocked] = useState(false);
  const [view, setView] = useState<'main' | 'admin' | 'repair' | 'broadcast' | 'timetable' | 'letters' | 'meal' | 'academic'>('main');
  const [homeAnimKey, setHomeAnimKey] = useState(0);
  const [runGifSrc, setRunGifSrc] = useState('');

  // 다른 화면에서 홈으로 들어오면 재생 (첫 화면 포함)
  useEffect(() => {
    if (view === 'main') setHomeAnimKey((k) => k + 1);
  }, [view]);

  // 홈에 있는 상태에서 홈 메뉴/로고를 다시 눌러도 재생
  const goHome = () => {
    if (view === 'main') setHomeAnimKey((k) => k + 1);
    else setView('main');
  };

  useEffect(() => {
    if (homeAnimKey === 0) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    runGifBlobPromise ||= fetch('/run.gif').then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.blob();
    });
    runGifBlobPromise
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setRunGifSrc(objectUrl);
      })
      .catch(() => {
        runGifBlobPromise = null;
        if (!cancelled) setRunGifSrc(`/run.gif?play=${homeAnimKey}`); // 실패 시 주소를 바꿔 재생
      });
    return () => {
      cancelled = true;
      if (objectUrl) {
        const url = objectUrl;
        setTimeout(() => URL.revokeObjectURL(url), 3000);
      }
    };
  }, [homeAnimKey]);
  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState(false);
  const [adminId, setAdminId] = useState("");
  const [adminPw, setAdminPw] = useState("");
  const [departments, setDepartments] = useState<Department[]>([]);
  
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [schedules, setSchedules] = useState<ScheduleEntry[]>([]);
  const [repairs, setRepairs] = useState<RepairEntry[]>([]);
  const [isRepairModalOpen, setIsRepairModalOpen] = useState(false);
  const [repairEditData, setRepairEditData] = useState<RepairEntry | null>(null);
  const [isSavingRepair, setIsSavingRepair] = useState(false);
  const [isDeletingRepair, setIsDeletingRepair] = useState(false);
  const [isRepairerModalOpen, setIsRepairerModalOpen] = useState(false);
  const [repairerTarget, setRepairerTarget] = useState<RepairEntry | null>(null);
  const [repairerNoteInput, setRepairerNoteInput] = useState("");
  const [isSavingRepairerNote, setIsSavingRepairerNote] = useState(false);
  const [repairListMode, setRepairListMode] = useState<'active' | 'completed'>('active');
  const [repairPage, setRepairPage] = useState(1);
  const [completingRepairId, setCompletingRepairId] = useState<number | null>(null);
  const [meals, setMeals] = useState<any[]>([]);
  const [academicSchedules, setAcademicSchedules] = useState<any[]>([]);
  const [isLoadingMeals, setIsLoadingMeals] = useState(false);
  const [isLoadingAcademic, setIsLoadingAcademic] = useState(false);
  const [academicStartDate, setAcademicStartDate] = useState(formatDate(new Date()));
  const [academicEndDate, setAcademicEndDate] = useState(formatDate(new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + 22)));
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [activeDept, setActiveDept] = useState<{ code: string; name: string } | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editAttachments, setEditAttachments] = useState<AttachmentItem[]>([]);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [isSavingDepts, setIsSavingDepts] = useState(false);
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);
  const [isDeletingSchedule, setIsDeletingSchedule] = useState(false);
  const [isRepeatRangeModalOpen, setIsRepeatRangeModalOpen] = useState(false);
  const [isRepeatSaveEnabled, setIsRepeatSaveEnabled] = useState(false);
  const [repeatStartDate, setRepeatStartDate] = useState(formatDate(new Date()));
  const [repeatEndDate, setRepeatEndDate] = useState(formatDate(new Date()));
  const [error, setError] = useState("");
  const [adminToken, setAdminToken] = useState("");
  const [entryPassword, setEntryPassword] = useState("");
  const [isSavingEntryPassword, setIsSavingEntryPassword] = useState(false);
  const [isBulkDeletingAttachments, setIsBulkDeletingAttachments] = useState(false);
  const [isSchedulePrintModalOpen, setIsSchedulePrintModalOpen] = useState(false);
  // 기자재 수리 출력: 기간 선택 (신청 날짜 기준)
  const [isRepairPrintModalOpen, setIsRepairPrintModalOpen] = useState(false);
  const [repairPrintStart, setRepairPrintStart] = useState('');
  const [repairPrintEnd, setRepairPrintEnd] = useState('');
  const [printStartDate, setPrintStartDate] = useState(formatDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [printEndDate, setPrintEndDate] = useState(formatDate(new Date()));
  const [printSchedules, setPrintSchedules] = useState<ScheduleEntry[]>([]);
  const [hasLoadedPrintSchedules, setHasLoadedPrintSchedules] = useState(false);
  const [isLoadingPrintSchedules, setIsLoadingPrintSchedules] = useState(false);
  const [noticeSchedule, setNoticeSchedule] = useState<ScheduleEntry | null>(null);
  const [isLoadingNotice, setIsLoadingNotice] = useState(false);

  const fetchDepartments = async (token?: string) => {
    try {
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch('/api/departments', { headers });
      if (res.ok) {
        const data = await res.json();
        setDepartments(data);
      }
    } catch (err) {
      console.error("Failed to fetch departments", err);
    }
  };

  useEffect(() => {
    fetchDepartments();
  }, []);

  const fetchSchedules = async (date: string) => {
    try {
      const res = await fetch(`/api/schedules/${date}`);
      if (res.ok) {
        const data = await res.json();
        const rows = Array.isArray(data) ? data : [];
        setSchedules(rows.filter((item: ScheduleEntry) => item.dept_code !== STUDENT_COUNT_DEPT_CODE));
      }
    } catch (err) {
      console.error("Failed to fetch schedules", err);
    }
  };

  useEffect(() => {
    fetchSchedules(formatDate(selectedDate));
  }, [selectedDate]);

  const fetchNoticeSchedule = async () => {
    setIsLoadingNotice(true);
    try {
      const res = await fetch('/api/schedules/notice');
      if (res.ok) {
        const data = await res.json();
        setNoticeSchedule(data || null);
      }
    } catch (err) {
      console.error("Failed to fetch notice schedule", err);
    } finally {
      setIsLoadingNotice(false);
    }
  };

  useEffect(() => {
    fetchNoticeSchedule();
  }, []);

  const fetchRepairs = async () => {
    try {
      const res = await fetch('/api/repairs');
      if (res.ok) {
        const data = await res.json();
        setRepairs(data.map((r: any) => ({ ...r, is_completed: !!r.is_completed })));
      }
    } catch (err) {
      console.error("Failed to fetch repairs", err);
    }
  };

  useEffect(() => {
    if (view === 'repair') {
      fetchRepairs();
    }
  }, [view]);

  // 완료처리 / 완료 취소 (확인 후 처리 → 진행 중 목록과 '완료된 기자재 수리건' 목록 사이 이동)
  const handleToggleRepair = async (repair: RepairEntry, completed: boolean) => {
    if (!repair.id) return;
    const label = `${repair.date.replace(/-/g, '.')} 「${repair.content.slice(0, 30)}」`;
    if (!window.confirm(completed ? `${label}을(를) 완료처리할까요?` : `${label}의 완료를 취소할까요?`)) return;
    setCompletingRepairId(repair.id);
    try {
      const res = await fetch(`/api/repairs/${repair.id}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_completed: completed })
      });
      if (res.ok) {
        await fetchRepairs();
      } else {
        const body = await res.json().catch(() => ({}));
        alert("처리 실패: " + (body.error || `HTTP ${res.status}`));
      }
    } catch (err) {
      console.error("Failed to toggle repair", err);
      alert("처리 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.");
    } finally {
      setCompletingRepairId(null);
    }
  };

  const handleSaveRepair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repairEditData) return;
    
    setIsSavingRepair(true);
    try {
      const res = await fetch('/api/repairs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(repairEditData)
      });
      if (res.ok) {
        setIsRepairModalOpen(false);
        setRepairEditData(null);
        fetchRepairs();
      }
    } catch (err) {
      console.error("Failed to save repair", err);
    } finally {
      setIsSavingRepair(false);
    }
  };

  const handleDeleteRepair = async () => {
    if (!repairEditData?.id) return;

    const ok = window.confirm("해당 수리신청 항목을 영구 삭제하시겠습니까?");
    if (!ok) return;

    setIsDeletingRepair(true);
    try {
      const res = await fetch(`/api/repairs/${repairEditData.id}`, {
        method: 'DELETE',
      });

      if (res.ok) {
        setIsRepairModalOpen(false);
        setRepairEditData(null);
        fetchRepairs();
      } else {
        const body = await res.json().catch(() => ({}));
        alert("삭제 실패: " + (body.error || `HTTP ${res.status}`));
      }
    } catch (err) {
      console.error("Failed to delete repair", err);
      alert("삭제 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.");
    } finally {
      setIsDeletingRepair(false);
    }
  };

  const handleOpenRepairerModal = (repair: RepairEntry) => {
    setRepairerTarget(repair);
    setRepairerNoteInput(repair.repairer_note || "");
    setIsRepairerModalOpen(true);
  };

  const handleSaveRepairerNote = async () => {
    if (!repairerTarget?.id) return;

    setIsSavingRepairerNote(true);
    try {
      const res = await fetch(`/api/repairs/${repairerTarget.id}/repairer`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repairer_note: repairerNoteInput })
      });

      if (res.ok) {
        setIsRepairerModalOpen(false);
        setRepairerTarget(null);
        setRepairerNoteInput("");
        fetchRepairs();
      } else {
        const body = await res.json().catch(() => ({}));
        alert("저장 실패: " + (body.error || `HTTP ${res.status}`));
      }
    } catch (err) {
      console.error("Failed to save repairer note", err);
      alert("저장 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.");
    } finally {
      setIsSavingRepairerNote(false);
    }
  };

  const getRepairsInPrintRange = () =>
    repairs
      .filter((repair) => repair.date >= repairPrintStart && repair.date <= repairPrintEnd)
      .sort((a, b) => (a.date === b.date ? Number(a.id || 0) - Number(b.id || 0) : a.date.localeCompare(b.date)));

  const handleOpenRepairPrintModal = () => {
    const today = new Date();
    setRepairPrintStart(formatDate(new Date(today.getFullYear(), today.getMonth(), 1)));
    setRepairPrintEnd(formatDate(new Date(today.getFullYear(), today.getMonth() + 1, 0)));
    setIsRepairPrintModalOpen(true);
  };

  const handlePrintRepairs = () => {
    if (!repairPrintStart || !repairPrintEnd) {
      alert("출력 기간을 선택해 주세요.");
      return;
    }
    if (repairPrintStart > repairPrintEnd) {
      alert("시작일은 종료일보다 늦을 수 없습니다.");
      return;
    }
    const printRepairs = getRepairsInPrintRange();
    if (printRepairs.length === 0) {
      alert("해당 기간에 출력할 수리신청 내역이 없습니다.");
      return;
    }
    setIsRepairPrintModalOpen(false);

    const printWindow = window.open('', '_blank', 'width=1024,height=768');
    if (!printWindow) {
      alert("팝업이 차단되어 인쇄 창을 열 수 없습니다. 팝업 허용 후 다시 시도해 주세요.");
      return;
    }

    const rowsHtml = printRepairs
      .map(
        (repair) => `
          <tr>
            <td>${escapeHtml(repair.date.replace(/-/g, '.'))}</td>
            <td>${escapeHtml(repair.content)}</td>
            <td>${escapeHtml(repair.location)}</td>
            <td>${escapeHtml(repair.applicant)}</td>
            <td>${repair.is_completed ? '완료' : '미완료'}</td>
          </tr>
        `
      )
      .join('');

    const printHtml = `
      <!DOCTYPE html>
      <html lang="ko">
        <head>
          <meta charset="UTF-8" />
          <title>기자재 수리신청 출력</title>
          <style>
            body {
              font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif;
              margin: 24px;
              color: #0f172a;
            }
            h1 {
              margin: 0 0 6px;
              font-size: 20px;
            }
            p {
              margin: 0 0 16px;
              color: #475569;
              font-size: 12px;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              table-layout: auto;
            }
            th, td {
              border: 1px solid #cbd5e1;
              padding: 8px;
              font-size: 12px;
              vertical-align: top;
              word-break: break-word;
            }
            th {
              background: #f1f5f9;
              text-align: left;
            }
            @media print {
              body {
                margin: 10mm;
              }
            }
          </style>
        </head>
        <body>
          <h1>기자재 수리신청 현황</h1>
          <p>기간: ${escapeHtml(repairPrintStart.replace(/-/g, '.'))} ~ ${escapeHtml(repairPrintEnd.replace(/-/g, '.'))} · 총 ${printRepairs.length}건 · 출력일: ${escapeHtml(formatDate(new Date()).replace(/-/g, '.'))}</p>
          <table>
            <thead>
              <tr>
                <th style="width: 14%;">날짜</th>
                <th style="width: 40%;">내용</th>
                <th style="width: 16%;">장소</th>
                <th style="width: 16%;">신청자</th>
                <th style="width: 14%;">완료여부</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(printHtml);
    printWindow.document.close();

    printWindow.onload = () => {
      printWindow.focus();
      printWindow.print();
      printWindow.onafterprint = () => printWindow.close();
    };
  };

  const handleExportRepairsToExcel = async () => {
    if (repairs.length === 0) {
      alert("저장할 수리신청 내역이 없습니다.");
      return;
    }

    try {
      const XLSX = await import('xlsx');
      const rows = repairs.map((repair, index) => ({
        번호: index + 1,
        날짜: repair.date.replace(/-/g, '.'),
        내용: repair.content,
        장소: repair.location,
        신청자: repair.applicant,
        완료여부: repair.is_completed ? '완료' : '미완료',
        수리자내용: repair.repairer_note || '',
      }));

      const worksheet = XLSX.utils.json_to_sheet(rows);
      worksheet['!cols'] = [
        { wch: 8 },
        { wch: 14 },
        { wch: 60 },
        { wch: 18 },
        { wch: 14 },
        { wch: 12 },
        { wch: 36 },
      ];

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, '수리신청');

      const fileDate = formatDate(new Date()).replace(/-/g, '');
      XLSX.writeFile(workbook, `기자재_수리신청_${fileDate}.xlsx`);
    } catch (err) {
      console.error("Failed to export repairs to Excel", err);
      alert("엑셀 저장 중 오류가 발생했습니다.");
    }
  };

  const handleOpenSchedulePrintModal = () => {
    const today = new Date();
    setPrintStartDate(formatDate(new Date(today.getFullYear(), today.getMonth(), 1)));
    setPrintEndDate(formatDate(today));
    setPrintSchedules([]);
    setHasLoadedPrintSchedules(false);
    setIsSchedulePrintModalOpen(true);
  };

  const handleFetchSchedulesForPrint = async () => {
    if (!printStartDate || !printEndDate) {
      alert("시작일과 종료일을 모두 선택해 주세요.");
      return;
    }

    if (printStartDate > printEndDate) {
      alert("시작일은 종료일보다 늦을 수 없습니다.");
      return;
    }

    setIsLoadingPrintSchedules(true);
    try {
      const query = new URLSearchParams({
        start: printStartDate,
        end: printEndDate,
      });
      const res = await fetch(`/api/schedules?${query.toString()}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert("조회 실패: " + (body.error || `HTTP ${res.status}`));
        return;
      }

      const data = await res.json();
      const rows = Array.isArray(data) ? data : [];
      setPrintSchedules(rows.filter((item: ScheduleEntry) => item.dept_code !== STUDENT_COUNT_DEPT_CODE));
      setHasLoadedPrintSchedules(true);
    } catch (err) {
      console.error("Failed to fetch schedules for print", err);
      alert("출력용 데이터를 불러오는 중 오류가 발생했습니다.");
    } finally {
      setIsLoadingPrintSchedules(false);
    }
  };

  const handlePrintSchedulesByRange = () => {
    if (printSchedules.length === 0) {
      alert("출력할 알림장 데이터가 없습니다. 먼저 기간 조회를 실행해 주세요.");
      return;
    }

    const printWindow = window.open('', '_blank', 'width=1024,height=768');
    if (!printWindow) {
      alert("팝업이 차단되어 인쇄 창을 열 수 없습니다. 팝업 허용 후 다시 시도해 주세요.");
      return;
    }

    const groupedByDate = printSchedules.reduce<Record<string, ScheduleEntry[]>>((acc, row) => {
      if (!acc[row.date]) acc[row.date] = [];
      acc[row.date].push(row);
      return acc;
    }, {});

    const sectionHtml = Object.keys(groupedByDate)
      .sort((a, b) => a.localeCompare(b))
      .map((date) => {
        const rowsHtml = groupedByDate[date]
          .map((entry) => `
            <tr>
              <td class="dept-cell">${escapeHtml(entry.dept_name)}</td>
              <td class="content-cell">${contentToHtml(entry.content || '')}</td>
            </tr>
          `)
          .join('');

        return `
          <section class="print-section">
            <h2>${escapeHtml(date.replace(/-/g, '.'))}(${['일', '월', '화', '수', '목', '금', '토'][new Date(`${date}T00:00:00`).getDay()] ?? ''})</h2>
            <table>
              <colgroup>
                <col class="dept-col" />
                <col />
              </colgroup>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </section>
        `;
      })
      .join('');

    const printHtml = `
      <!DOCTYPE html>
      <html lang="ko">
        <head>
          <meta charset="UTF-8" />
          <title>알림장 출력</title>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
          <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@100..900&display=swap" />
          <style>
            body {
              font-family: 'Noto Sans KR', 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif;
              margin: 24px;
              color: #0f172a;
              line-height: 1.45;
            }
            h1 {
              margin: 0 0 8px;
              font-size: 22px;
            }
            .meta {
              margin: 0;
              font-size: 12px;
              color: #475569;
            }
            .print-section {
              margin-top: 18px;
              break-inside: avoid;
            }
            h2 {
              margin: 0 0 8px;
              font-size: 15px;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
            }
            .dept-col {
              width: 132px;
            }
            th, td {
              border: 1px solid #cbd5e1;
              padding: 8px;
              vertical-align: top;
              font-size: 12px;
              word-break: break-word;
            }
            .dept-cell {
              white-space: nowrap;
              word-break: keep-all;
              font-weight: 700;
            }
            .content-cell {
              width: auto;
            }
            th {
              background: #f1f5f9;
              text-align: left;
            }
            @page {
              size: A4;
              margin: 6mm;
            }
            @media print {
              body {
                margin: 10mm;
              }
            }
          </style>
        </head>
        <body>
          <h1>알림장 일정표</h1>
          <p class="meta">기간: ${escapeHtml(printStartDate.replace(/-/g, '.'))} ~ ${escapeHtml(printEndDate.replace(/-/g, '.'))}</p>
          ${sectionHtml}
        </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(printHtml);
    printWindow.document.close();

    printWindow.onload = async () => {
      // 인쇄용 웹폰트(Noto Sans KR)가 모두 로드된 뒤 인쇄 (최대 3초 대기)
      try {
        const fonts = printWindow.document.fonts;
        await Promise.race([
          Promise.all([
            fonts.load("400 12px 'Noto Sans KR'", '가나다'),
            fonts.load("700 12px 'Noto Sans KR'", '가나다'),
          ]).then(() => fonts.ready),
          new Promise((resolve) => setTimeout(resolve, 3000)),
        ]);
      } catch {
        // 폰트 대기 실패 시에도 인쇄는 진행
      }
      printWindow.focus();
      printWindow.print();
      printWindow.onafterprint = () => printWindow.close();
    };
  };

  const daysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
  const firstDayOfMonth = (year: number, month: number) => new Date(year, month, 1).getDay();

  const calendarDays = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const days = [];
    const totalDays = daysInMonth(year, month);
    const startDay = firstDayOfMonth(year, month);

    // Padding for previous month
    for (let i = 0; i < startDay; i++) {
      days.push(null);
    }

    for (let i = 1; i <= totalDays; i++) {
      days.push(new Date(year, month, i));
    }

    return days;
  }, [currentDate]);

  const fetchMeals = async (date: Date) => {
    setIsLoadingMeals(true);
    try {
      // Get Monday and Friday of the week containing the date
      // If Sunday, we show the upcoming week (Monday-Friday)
      const day = date.getDay();
      const diffToMonday = day === 0 ? 1 : 1 - day;
      const monday = new Date(date);
      monday.setDate(date.getDate() + diffToMonday);
      
      const friday = new Date(monday);
      friday.setDate(monday.getDate() + 4);

      const formatYmd = (d: Date) => {
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}${month}${day}`;
      };

      const fromYmd = formatYmd(monday);
      const toYmd = formatYmd(friday);

      const apiKey = "3aeace82f952472ab2151a44cf0e736b";
      // ATPT_OFCDC_SC_CODE: B10 (Seoul), SD_SCHUL_CODE: 7130197 (Ogeum Middle School)
      const url = `https://open.neis.go.kr/hub/mealServiceDietInfo?KEY=${apiKey}&Type=json&ATPT_OFCDC_SC_CODE=B10&SD_SCHUL_CODE=7130197&MLSV_FROM_YMD=${fromYmd}&MLSV_TO_YMD=${toYmd}`;

      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.mealServiceDietInfo && data.mealServiceDietInfo[1] && data.mealServiceDietInfo[1].row) {
          setMeals(data.mealServiceDietInfo[1].row);
        } else {
          setMeals([]);
        }
      } else {
        setMeals([]);
      }
    } catch (err) {
      console.error("Failed to fetch meals", err);
      setMeals([]);
    } finally {
      setIsLoadingMeals(false);
    }
  };

  useEffect(() => {
    if (view === 'meal') {
      fetchMeals(selectedDate);
    }
  }, [view, selectedDate]);

  const fetchAcademicCalendar = async () => {
    setIsLoadingAcademic(true);
    try {
      const fromYmd = academicStartDate.replace(/-/g, '');
      const toYmd = academicEndDate.replace(/-/g, '');
      const apiKey = "3aeace82f952472ab2151a44cf0e736b";
      
      const url = `https://open.neis.go.kr/hub/SchoolSchedule?KEY=${apiKey}&Type=json&ATPT_OFCDC_SC_CODE=B10&SD_SCHUL_CODE=7130197&AA_FROM_YMD=${fromYmd}&AA_TO_YMD=${toYmd}`;

      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.SchoolSchedule && data.SchoolSchedule[1] && data.SchoolSchedule[1].row) {
          setAcademicSchedules(data.SchoolSchedule[1].row);
        } else {
          setAcademicSchedules([]);
        }
      } else {
        setAcademicSchedules([]);
      }
    } catch (err) {
      console.error("Failed to fetch academic calendar", err);
      setAcademicSchedules([]);
    } finally {
      setIsLoadingAcademic(false);
    }
  };

  useEffect(() => {
    if (view === 'academic') {
      fetchAcademicCalendar();
    }
  }, [view]);

  const handlePrevMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  };

  const handleDateClick = (date: Date) => {
    setSelectedDate(date);
  };

  const handleOpenPasswordModal = () => {
    setIsPasswordModalOpen(true);
    setPassword("");
    setError("");
  };

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const dept = departments.find(d => d.code === password);
    if (dept) {
      setActiveDept(dept);
      setIsPasswordModalOpen(false);
      
      // Check if there's existing content for this dept on this date
      const existing = schedules.find(s => s.dept_code === password);
      const targetSchedule = password === STUDENT_COUNT_DEPT_CODE ? (existing || noticeSchedule) : existing;
      setEditContent(targetSchedule ? targetSchedule.content : "");
      if (targetSchedule?.attachments && targetSchedule.attachments.length > 0) {
        setEditAttachments(targetSchedule.attachments.slice(0, 3));
      } else if (targetSchedule?.file_name && targetSchedule?.file_data) {
        setEditAttachments([
          {
            file_name: targetSchedule.file_name,
            file_data: targetSchedule.file_data,
            file_mime: "application/octet-stream",
            file_path: targetSchedule.file_path,
          },
        ]);
      } else {
        setEditAttachments([]);
      }
      setIsRepeatSaveEnabled(false);
      setIsRepeatRangeModalOpen(false);
      setRepeatStartDate(formatDate(selectedDate));
      setRepeatEndDate(formatDate(selectedDate));
      setIsEditorOpen(true);
    } else {
      setError("올바른 암호를 입력해주세요.");
    }
  };

  const parseInputDate = (value: string) => {
    const [year, month, day] = value.split('-').map(Number);
    if (!year || !month || !day) return null;
    return new Date(year, month - 1, day);
  };

  const buildDateRange = (start: string, end: string) => {
    const startDate = parseInputDate(start);
    const endDate = parseInputDate(end);
    if (!startDate || !endDate) return null;
    if (startDate > endDate) return null;

    const range: string[] = [];
    const cursor = new Date(startDate);
    while (cursor <= endDate) {
      range.push(formatDate(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    return range;
  };

  const handleConfirmRepeatRange = () => {
    if (!repeatStartDate || !repeatEndDate) {
      alert("시작일과 종료일을 모두 선택해 주세요.");
      return;
    }

    const dateRange = buildDateRange(repeatStartDate, repeatEndDate);
    if (!dateRange) {
      alert("시작일은 종료일보다 늦을 수 없습니다.");
      return;
    }

    if (dateRange.length > 14) {
      alert("반복일정은 최대 2주를 넘을수 없습니다.");
      return;
    }

    if (editAttachments.length > 0) {
      setEditAttachments([]);
      alert("기간 반복입력이 활성화되면 첨부파일을 등록할 수 없어 기존 첨부파일이 제거됩니다.");
    }

    setIsRepeatSaveEnabled(true);
    setIsRepeatRangeModalOpen(false);
  };

  const handleSave = async () => {
    if (!activeDept) return;
    setIsSavingSchedule(true);

    const singleDate = formatDate(selectedDate);
    const targetDates = isRepeatSaveEnabled
      ? buildDateRange(repeatStartDate, repeatEndDate)
      : [singleDate];

    if (!targetDates) {
      alert("시작일은 종료일보다 늦을 수 없습니다.");
      setIsSavingSchedule(false);
      return;
    }

    if (targetDates.length > 14) {
      alert("반복일정은 최대 2주를 넘을수 없습니다.");
      setIsSavingSchedule(false);
      return;
    }

    try {
      let attachmentsForSave: AttachmentItem[] = [];
      if (!isRepeatSaveEnabled) {
        try {
          attachmentsForSave = await uploadPendingAttachments(editAttachments.slice(0, 3), singleDate, activeDept.code);
        } catch (uploadErr) {
          console.error("Attachment upload failed", uploadErr);
          alert("첨부파일 업로드 실패: " + (uploadErr instanceof Error ? uploadErr.message : String(uploadErr)));
          return;
        }
      }

      for (const date of targetDates) {
        const payload = {
          date,
          dept_code: activeDept.code,
          dept_name: activeDept.name,
          content: editContent,
          attachments: attachmentsForSave,
        };

        const res = await fetch('/api/schedules', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          alert(`${date} 저장 실패: ` + (body.error || `HTTP ${res.status}`));
          return;
        }
      }

      await fetchSchedules(singleDate);
      await fetchNoticeSchedule();
      setIsEditorOpen(false);
      setIsRepeatRangeModalOpen(false);
      setIsRepeatSaveEnabled(false);
      setActiveDept(null);
    } catch (err) {
      console.error("Failed to save schedule", err);
      alert("저장 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.");
    } finally {
      setIsSavingSchedule(false);
    }
  };

  const handleDeleteSchedule = async () => {
    if (!activeDept) return;

    const ok = window.confirm("해당 일정과 첨부파일을 완전히 삭제하시겠습니까?");
    if (!ok) return;

    setIsDeletingSchedule(true);
    try {
      const res = await fetch('/api/schedules', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: formatDate(selectedDate),
          dept_code: activeDept.code,
        }),
      });

      if (res.ok) {
        await fetchSchedules(formatDate(selectedDate));
        await fetchNoticeSchedule();
        setEditContent("");
        setEditAttachments([]);
        setIsEditorOpen(false);
        setActiveDept(null);
      } else {
        const body = await res.json().catch(() => ({}));
        alert("삭제 실패: " + (body.error || `HTTP ${res.status}`));
      }
    } catch (err) {
      console.error("Failed to delete schedule", err);
      alert("삭제 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.");
    } finally {
      setIsDeletingSchedule(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adminId.trim(), password: adminPw })
      });
      if (res.ok) {
        const data = await res.json();
        setAdminToken(data.token);
        setIsAdminLoggedIn(true);
        fetchEntryPassword(data.token);
        fetchDepartments(data.token);
      } else {
        setError("이메일 또는 비밀번호가 올바르지 않습니다.");
      }
    } catch (err) {
      console.error("Admin login failed", err);
      setError("로그인 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.");
    }
  };

  const fetchEntryPassword = async (token?: string) => {
    try {
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch('/api/admin-settings/password', { headers });
      if (res.ok) {
        const data = await res.json();
        setEntryPassword(data.password || "");
      }
    } catch (err) {
      console.error("Failed to fetch entry password", err);
    }
  };

  const handleSaveEntryPassword = async () => {
    setIsSavingEntryPassword(true);
    try {
      const res = await fetch('/api/admin-settings/password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({ password: entryPassword })
      });
      if (res.ok) {
        alert("진입 암호가 저장되었습니다.");
      } else {
        const body = await res.json().catch(() => ({}));
        alert("저장 실패: " + (body.error || `HTTP ${res.status}`));
      }
    } catch (err) {
      console.error("Failed to save entry password", err);
      alert("저장 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.");
    } finally {
      setTimeout(() => setIsSavingEntryPassword(false), 800);
    }
  };

  const handleBulkDeleteAttachments = async () => {
    const ok = window.confirm("오늘 날짜 기준 7일 전(포함) 첨부파일을 일괄 삭제하시겠습니까?");
    if (!ok) return;

    setIsBulkDeletingAttachments(true);
    try {
      const res = await fetch('/api/attachments/bulk-delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        // Use the user's local computer date as requested.
        body: JSON.stringify({ today: formatDate(new Date()) })
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert("일괄 삭제 실패: " + (body.error || `HTTP ${res.status}`));
        return;
      }

      const cleanedCount = Number(body.cleanedCount || 0);
      const cutoffDate = body.cutoffDate ? ` (기준일: ${body.cutoffDate})` : "";
      alert(`첨부파일 ${cleanedCount}건을 일괄 삭제했습니다.${cutoffDate}`);
      await fetchSchedules(formatDate(selectedDate));
    } catch (err) {
      console.error("Failed to bulk delete attachments", err);
      alert("일괄 삭제 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.");
    } finally {
      setIsBulkDeletingAttachments(false);
    }
  };

  const handleSaveDepartments = async () => {
    setIsSavingDepts(true);
    try {
      const res = await fetch('/api/departments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({ departments })
      });
      if (res.ok) {
        alert("부서 정보가 저장되었습니다.");
        fetchDepartments(adminToken);
      } else {
        const body = await res.json().catch(() => ({}));
        alert("저장 실패: " + (body.error || `HTTP ${res.status}`));
      }
    } catch (err) {
      console.error("Failed to save departments", err);
      alert("저장 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.");
    } finally {
      setTimeout(() => setIsSavingDepts(false), 800);
    }
  };

  const updateDept = (index: number, field: keyof Department, value: string) => {
    const newDepts = [...departments];
    newDepts[index] = { ...newDepts[index], [field]: value };
    setDepartments(newDepts);
  };

  const addDept = () => {
    setDepartments([...departments, { code: "", name: "" }]);
  };

  const removeDept = (index: number) => {
    setDepartments(departments.filter((_, i) => i !== index));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isRepeatSaveEnabled) {
      alert("기간 반복입력이 활성화된 상태에서는 첨부파일을 등록할 수 없습니다.");
      e.target.value = "";
      return;
    }

    const selectedFiles: File[] = Array.from(e.target.files || []);
    if (selectedFiles.length === 0) return;

    const currentCount = editAttachments.length;
    if (currentCount + selectedFiles.length > 3) {
      alert("부서별 첨부파일은 최대 3개까지 등록할 수 있습니다.");
      e.target.value = "";
      return;
    }

    const oversized = selectedFiles.find((file) => file.size > MAX_ATTACHMENT_BYTES);
    if (oversized) {
      alert(`첨부파일은 각각 3MB 이하여야 합니다.\n(${oversized.name}: ${(oversized.size / 1024 / 1024).toFixed(1)}MB)`);
      e.target.value = "";
      return;
    }

    // 파일은 저장 버튼을 누를 때 Supabase Storage로 직접 업로드한다 (서버 요청 크기 제한 회피)
    const newItems: AttachmentItem[] = selectedFiles.map((file) => ({
      file_name: file.name,
      file_data: "",
      file_mime: file.type || "application/octet-stream",
      file,
    }));
    setEditAttachments((prev) => [...prev, ...newItems].slice(0, 3));
    e.target.value = "";
  };

  /** 새 첨부파일을 Storage에 직접 업로드하고, 서버에 보낼 첨부 목록(경로 참조)을 돌려준다 */
  const uploadPendingAttachments = async (items: AttachmentItem[], date: string, deptCode: string) => {
    const result: AttachmentItem[] = [];
    for (const item of items) {
      if (!item.file) {
        const { file: _unused, ...rest } = item;
        result.push(rest);
        continue;
      }

      const urlRes = await fetch('/api/schedules/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, dept_code: deptCode, file_name: item.file.name, file_size: item.file.size }),
      });
      const urlBody = await urlRes.json().catch(() => ({}));
      if (!urlRes.ok || !urlBody.signedUrl || !urlBody.path) {
        throw new Error(`${item.file_name}: ${urlBody.error || `업로드 준비 실패 (HTTP ${urlRes.status})`}`);
      }

      const putRes = await fetch(urlBody.signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': item.file.type || 'application/octet-stream', 'x-upsert': 'false' },
        body: item.file,
      });
      if (!putRes.ok) {
        const text = await putRes.text().catch(() => '');
        throw new Error(`${item.file_name}: 업로드 실패 (HTTP ${putRes.status}) ${text.slice(0, 120)}`);
      }

      result.push({ file_name: item.file_name, file_path: urlBody.path, file_data: '', file_mime: item.file_mime });
    }
    return result;
  };

  const handleDownloadFile = async (fileUrl?: string, fileName?: string) => {
    if (!fileUrl) return;

    try {
      const res = await fetch(fileUrl);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = fileName || 'download';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      console.error('Failed to download file', err);
      window.open(fileUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const renderHeader = (title: string, onBack?: () => void) => (
    // 화면 전체 폭 흰색 헤더 바 (부모 컨테이너 폭을 벗어나 화면 양 끝까지 확장, 페이지 상단에 밀착)
    <header className="sticky top-0 z-50 mb-4 md:mb-8 -mt-4 md:-mt-8 w-screen ml-[calc(50%-50vw)] bg-white/95 backdrop-blur-sm border-b border-[#e2e8f0]">
     <div className="max-w-[1700px] mx-auto px-4 md:px-7 py-2 md:py-3 flex flex-col md:flex-row items-center justify-between gap-2 md:gap-4">
      <div className="flex items-center gap-4">
        {onBack && (
          <button 
            onClick={onBack} 
            className="p-2 hover:bg-white rounded-lg transition-colors border border-[#e2e8f0]"
          >
            <ChevronLeft size={24} />
          </button>
        )}
        {/* 로고 (누르면 홈으로) */}
        <h1 className="m-0">
          <button
            type="button"
            onClick={goHome}
            className="block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6]"
            title="홈으로"
          >
            <img src="/ogeum-logo.png" alt={title} className="h-11 md:h-14 w-auto select-none" draggable={false} />
          </button>
        </h1>
        {/* 로고 옆 달리는 캐릭터 (메인 화면에만 표시, 홈에 올 때마다 1회 재생, 장식용, '애니메이션 줄이기' 설정 사용자에게는 숨김) */}
        {view === 'main' && runGifSrc && (
          <img
            key={homeAnimKey}
            src={runGifSrc}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="h-12 md:h-16 w-auto select-none pointer-events-none motion-reduce:hidden"
          />
        )}
      </div>
      <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-4 md:gap-6 max-w-full min-w-0">
        <nav className="flex items-center gap-3 md:gap-6 text-xs md:text-sm font-bold text-[#64748b] whitespace-nowrap max-w-full overflow-x-auto px-3 py-1.5 max-md:flex-wrap max-md:justify-center max-md:gap-x-4 max-md:gap-y-2 max-md:text-[13px] max-md:overflow-visible">

          <button onClick={goHome} className={`hover:text-[#0f172a] hover:scale-[1.2] transition-all duration-150 whitespace-nowrap ${view === 'main' ? 'text-[#3b82f6]' : ''}`}>홈</button>
          <div className="w-px h-3 bg-[#e2e8f0] shrink-0 max-md:hidden" />
          <button onClick={() => setView('timetable')} className={`hover:text-[#0f172a] hover:scale-[1.2] transition-all duration-150 whitespace-nowrap ${view === 'timetable' ? 'text-[#0f172a] underline underline-offset-4' : ''}`}>시간표 조회</button>
          <div className="w-px h-3 bg-[#e2e8f0] shrink-0 max-md:hidden" />
          <button onClick={() => setView('repair')} className={`hover:text-[#0f172a] hover:scale-[1.2] transition-all duration-150 whitespace-nowrap ${view === 'repair' ? 'text-[#0f172a] underline underline-offset-4' : ''}`}>기자재 수리신청</button>
          <div className="w-px h-3 bg-[#e2e8f0] shrink-0 max-md:hidden" />
          <button onClick={() => setView('broadcast')} className={`hover:text-[#0f172a] hover:scale-[1.2] transition-all duration-150 whitespace-nowrap ${view === 'broadcast' ? 'text-[#0f172a] underline underline-offset-4' : ''}`}>방송사용신청</button>
          <div className="w-px h-3 bg-[#e2e8f0] shrink-0 max-md:hidden" />
          <button onClick={() => setView('letters')} className={`hover:text-[#0f172a] hover:scale-[1.2] transition-all duration-150 whitespace-nowrap ${view === 'letters' ? 'text-[#0f172a] underline underline-offset-4' : ''}`}>가정통신문 등록</button>
          <div className="w-px h-3 bg-[#e2e8f0] shrink-0 max-md:hidden" />
          <button onClick={() => setView('meal')} className={`hover:text-[#0f172a] hover:scale-[1.2] transition-all duration-150 whitespace-nowrap ${view === 'meal' ? 'text-[#0f172a] underline underline-offset-4' : ''}`}>금주의 급식</button>
          <div className="w-px h-3 bg-[#e2e8f0] shrink-0 max-md:hidden" />
          <button onClick={() => setView('academic')} className={`hover:text-[#0f172a] hover:scale-[1.2] transition-all duration-150 whitespace-nowrap ${view === 'academic' ? 'text-[#0f172a] underline underline-offset-4' : ''}`}>학사력</button>
        </nav>
        <div className="bg-white px-3 py-1 md:px-4 md:py-2 rounded-xl shadow-sm border border-[#e2e8f0] flex items-center gap-2">
          <CalendarIcon size={18} className="text-[#3b82f6]" />
          <span className="font-medium text-sm md:text-base">{formatDate(new Date())}</span>
        </div>
      </div>
     </div>
    </header>
  );

  const renderEmptyPage = (title: string) => (
    <div className="min-h-screen overflow-x-clip bg-[#f8fafc] text-[#1e293b] font-sans p-4 md:p-8 flex flex-col">
      <div className="max-w-7xl mx-auto flex-1 w-full min-w-0">
        {renderHeader('OGEUM NEST', () => setView('main'))}
        <div className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] min-h-[600px] flex flex-col items-center justify-center p-12">
          <div className="bg-slate-50 p-8 rounded-full mb-6">
            <School size={64} className="text-slate-300" />
          </div>
          <h2 className="text-3xl font-bold text-[#0f172a] mb-4">{title}</h2>
          <p className="text-[#64748b] text-lg">이 페이지는 준비 중입니다. 곧 새로운 내용이 추가될 예정입니다.</p>
        </div>
      </div>
      <footer className="mt-12 py-8 border-t border-[#e2e8f0]">
        <div className="max-w-7xl mx-auto flex items-center justify-center gap-6 text-sm font-medium text-[#64748b]">
          <button 
            onClick={() => setView('admin')}
            className="flex items-center gap-1.5 text-white hover:text-[#64748b] focus-visible:text-[#64748b] transition-colors group"
          >
            <Settings size={16} className="group-hover:rotate-45 transition-transform" />
            ADMIN SITE
          </button>
        </div>
      </footer>
    </div>
  );

  const REPAIR_PAGE_SIZE = 15;
  const activeRepairs = repairs.filter((r) => !r.is_completed);
  const completedRepairs = repairs.filter((r) => r.is_completed);
  const repairListItems = repairListMode === 'active' ? activeRepairs : completedRepairs;
  const repairTotalPages = Math.max(1, Math.ceil(repairListItems.length / REPAIR_PAGE_SIZE));
  const repairCurrentPage = Math.min(repairPage, repairTotalPages);
  const pagedRepairs = repairListItems.slice((repairCurrentPage - 1) * REPAIR_PAGE_SIZE, repairCurrentPage * REPAIR_PAGE_SIZE);
  const switchRepairMode = (mode: 'active' | 'completed') => {
    setRepairListMode(mode);
    setRepairPage(1);
  };

  const renderRepairView = () => (
    <div className="max-w-6xl mx-auto px-0 py-2 md:px-4 md:py-8">
      <div className="bg-white rounded-3xl shadow-xl border border-[#e2e8f0] overflow-hidden">
        <div className="bg-[#0f172a] p-4 md:p-6 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="bg-blue-500/20 p-2 rounded-xl">
              <Wrench size={24} className="text-blue-400" />
            </div>
            <div>
              <h2 className="text-xl font-bold whitespace-nowrap">
                {repairListMode === 'active' ? '기자재 수리신청 현황' : '완료된 기자재 수리건'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {repairListMode === 'active'
                  ? '학교 기자재 수리 신청 내역을 확인하고 관리합니다. 수리가 끝난 항목은 완료처리 칸을 체크하세요.'
                  : '완료처리된 수리건입니다. 체크를 풀면 신청 현황으로 돌아갑니다.'}
              </p>
            </div>
          </div>
          <button 
            onClick={() => setView('main')}
            className="p-2 hover:bg-white/10 rounded-full transition-colors"
          >
            <X size={24} />
          </button>
        </div>

        <p className="md:hidden px-4 pt-3 text-xs text-slate-400">← 표를 옆으로 밀면 다른 항목도 볼 수 있습니다.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse max-md:min-w-[760px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100">
                <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">날짜</th>
                <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">내용</th>
                <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">장소</th>
                <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">신청자</th>
                <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-center">
                  완료처리
                </th>
                <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">관리</th>
                <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">수리자</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {repairListItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-slate-400 italic">
                    {repairListMode === 'active' ? '신청된 수리 내역이 없습니다.' : '완료된 기자재 수리건이 없습니다.'}
                  </td>
                </tr>
              ) : (
                pagedRepairs.map((repair) => (
                  <tr
                    key={repair.id}
                    onClick={() => {
                      setRepairEditData(repair);
                      setIsRepairModalOpen(true);
                    }}
                    className="cursor-pointer hover:bg-blue-50/60 transition-colors"
                  >
                    <td className="px-6 py-1.5 text-sm text-slate-600 font-medium">{repair.date.replace(/-/g, '.')}</td>
                    <td className="px-6 py-1.5 text-sm text-slate-900 font-bold">{repair.content}</td>
                    <td className="px-6 py-1.5 text-sm text-slate-600">{repair.location}</td>
                    <td className="px-6 py-1.5 text-sm text-slate-600">{repair.applicant}</td>
                    <td className="px-6 py-1.5 text-center">
                      {/* 체크하면 완료된 기자재 수리건으로, 체크를 풀면 신청 현황으로 */}
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={repair.is_completed}
                        onClick={(e) => { e.stopPropagation(); handleToggleRepair(repair, !repair.is_completed); }}
                        disabled={completingRepairId === repair.id}
                        title={repair.is_completed ? '체크를 풀면 신청 현황으로 돌아갑니다' : '체크하면 완료된 기자재 수리건으로 이동합니다'}
                        className={`cursor-pointer p-1 rounded-md transition-colors disabled:opacity-40 ${
                          repair.is_completed ? 'text-green-600 hover:bg-green-50' : 'text-slate-300 hover:text-slate-400 hover:bg-slate-100'
                        }`}
                      >
                        {repair.is_completed ? <CheckSquare size={22} /> : <Square size={22} />}
                      </button>
                    </td>
                    <td className="px-6 py-1.5 text-right">
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setRepairEditData(repair);
                          setIsRepairModalOpen(true);
                        }}
                        className="cursor-pointer p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                      >
                        <Edit3 size={18} />
                      </button>
                    </td>
                    <td className="px-6 py-1.5 text-right">
                      <button
                        onClick={(e) => { e.stopPropagation(); handleOpenRepairerModal(repair); }}
                        className={`cursor-pointer p-1.5 rounded-lg transition-colors ${repair.repairer_note ? 'text-emerald-600 hover:bg-emerald-50' : 'text-slate-400 hover:bg-slate-100'}`}
                        title={repair.repairer_note ? '수리자 내용 수정' : '수리자 내용 입력'}
                      >
                        <MessageSquare size={18} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* 페이지 이동 (15개씩) */}
        {repairListItems.length > REPAIR_PAGE_SIZE && (
          <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-center gap-1">
            <button
              onClick={() => setRepairPage(Math.max(1, repairCurrentPage - 1))}
              disabled={repairCurrentPage === 1}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 transition-colors"
              title="이전 페이지"
            >
              <ChevronLeft size={18} />
            </button>
            {Array.from({ length: repairTotalPages }, (_, n) => n + 1).map((n) => (
              <button
                key={n}
                onClick={() => setRepairPage(n)}
                className={`min-w-[36px] h-9 px-2 rounded-lg text-sm font-bold transition-colors ${
                  n === repairCurrentPage ? 'bg-[#3b82f6] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {n}
              </button>
            ))}
            <button
              onClick={() => setRepairPage(Math.min(repairTotalPages, repairCurrentPage + 1))}
              disabled={repairCurrentPage === repairTotalPages}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 transition-colors"
              title="다음 페이지"
            >
              <ChevronRight size={18} />
            </button>
            <span className="ml-3 text-xs text-slate-400">
              총 {repairListItems.length}건 · {repairCurrentPage}/{repairTotalPages} 페이지
            </span>
          </div>
        )}

        <div className="p-6 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-center gap-3">
          {repairListMode === 'completed' ? (
            <button
              onClick={() => switchRepairMode('active')}
              className="bg-[#0f172a] text-white px-8 py-3 rounded-xl font-bold hover:bg-[#1e293b] transition-all shadow-lg flex items-center gap-2"
            >
              <ArrowLeft size={18} />
              신청 현황으로
              <span className="ml-0.5 px-2 py-0.5 rounded-full bg-white/15 text-xs">{activeRepairs.length}</span>
            </button>
          ) : (
          <>
          <button
            onClick={() => {
              setRepairEditData({
                date: formatDate(new Date()),
                content: "",
                location: "",
                applicant: "",
                is_completed: false,
                repairer_note: ""
              });
              setIsRepairModalOpen(true);
            }}
            className="bg-[#3b82f6] text-white px-8 py-3 rounded-xl font-bold hover:bg-[#2563eb] transition-all shadow-lg shadow-blue-100 flex items-center gap-2"
          >
            <Plus size={20} />
            기자재 수리 신청하기
          </button>
          <button
            onClick={() => switchRepairMode('completed')}
            className="bg-white text-[#0f172a] px-6 py-3 rounded-xl font-bold border border-slate-300 hover:bg-slate-100 transition-all flex items-center gap-2"
          >
            <CheckCircle2 size={18} className="text-emerald-600" />
            완료된 기자재 수리건
            <span className="ml-0.5 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs">{completedRepairs.length}</span>
          </button>
          <button
            onClick={handleOpenRepairPrintModal}
            className="bg-white text-[#0f172a] px-6 py-3 rounded-xl font-bold border border-slate-300 hover:bg-slate-100 transition-all flex items-center gap-2"
          >
            <Printer size={18} />
            출력하기
          </button>
          <button
            onClick={handleExportRepairsToExcel}
            className="bg-emerald-600 text-white px-6 py-3 rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 flex items-center gap-2"
          >
            <Download size={18} />
            엑셀저장
          </button>
          </>
          )}
        </div>
      </div>
    </div>
  );

  const renderModals = () => (
    <>
      {/* 기자재 수리 출력: 기간 선택 */}
      <AnimatePresence>
        {isRepairPrintModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl border border-[#e2e8f0] w-full max-w-md overflow-hidden"
            >
              <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
                <div className="flex items-center gap-3">
                  <div className="bg-blue-50 p-2 rounded-xl text-blue-600">
                    <Printer size={20} />
                  </div>
                  <h3 className="text-xl font-bold text-[#0f172a]">기자재 수리신청 출력</h3>
                </div>
                <button onClick={() => setIsRepairPrintModalOpen(false)} className="text-[#94a3b8] hover:text-[#1e293b]">
                  <X size={24} />
                </button>
              </div>
              <div className="p-6 space-y-5">
                <p className="text-sm text-slate-500">신청 날짜 기준으로 기간 안의 모든 수리신청을 출력합니다. (완료된 수리건 포함)</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-[#475569]">시작일</label>
                    <input
                      type="date"
                      value={repairPrintStart}
                      onChange={(e) => setRepairPrintStart(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-[#475569]">종료일</label>
                    <input
                      type="date"
                      value={repairPrintEnd}
                      onChange={(e) => setRepairPrintEnd(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none"
                    />
                  </div>
                </div>
                <p className="text-sm font-bold text-[#0f172a]">
                  {repairPrintStart && repairPrintEnd && repairPrintStart <= repairPrintEnd
                    ? `조회 결과: ${getRepairsInPrintRange().length}건`
                    : '기간을 올바르게 선택해 주세요.'}
                </p>
                <div className="flex gap-3">
                  <button
                    onClick={() => setIsRepairPrintModalOpen(false)}
                    className="flex-1 px-6 py-3 rounded-xl font-bold border border-[#e2e8f0] text-[#64748b] hover:bg-[#f8fafc] transition-colors"
                  >
                    취소
                  </button>
                  <button
                    onClick={handlePrintRepairs}
                    className="flex-1 px-6 py-3 rounded-xl font-bold bg-[#0f172a] text-white hover:bg-[#1e293b] transition-colors flex items-center justify-center gap-2"
                  >
                    <Printer size={18} />
                    출력하기
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Password Modal */}
      <AnimatePresence>
        {isPasswordModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-2xl shadow-2xl border border-[#e2e8f0] w-full max-w-md overflow-hidden"
            >
              <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between">
                <h3 className="text-xl font-bold text-[#0f172a]">부서 암호 입력</h3>
                <button onClick={() => setIsPasswordModalOpen(false)} className="text-[#94a3b8] hover:text-[#1e293b]">
                  <X size={24} />
                </button>
              </div>
              <form onSubmit={handlePasswordSubmit} className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-[#64748b] mb-2">암호 (3자리 숫자)</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="000"
                    maxLength={3}
                    autoFocus
                    className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] focus:border-transparent outline-none text-2xl tracking-[1em] text-center font-mono"
                  />
                </div>
                {error && <p className="text-red-500 text-sm font-medium">{error}</p>}
                <button
                  type="submit"
                  className="w-full bg-[#0f172a] text-white py-3 rounded-xl font-bold hover:bg-[#1e293b] transition-colors shadow-lg shadow-slate-200"
                >
                  확인
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Editor Modal */}
      <AnimatePresence>
        {isEditorOpen && activeDept && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div 
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 20, opacity: 0 }}
              className="bg-white rounded-2xl shadow-2xl border border-[#e2e8f0] w-full max-w-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
                <div className="flex items-center gap-3">
                  <div className="bg-white p-2 rounded-lg border border-[#e2e8f0] shadow-sm">
                    <Edit3 size={20} className="text-[#3b82f6]" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-[#0f172a]">일정 등록/수정</h3>
                    <p className="text-sm text-[#64748b]">{formatDate(selectedDate)} - {activeDept.name}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (isRepeatSaveEnabled) {
                        setIsRepeatSaveEnabled(false);
                        setIsRepeatRangeModalOpen(false);
                        setRepeatStartDate(formatDate(selectedDate));
                        setRepeatEndDate(formatDate(selectedDate));
                      } else {
                        setRepeatStartDate(repeatStartDate || formatDate(selectedDate));
                        setRepeatEndDate(repeatEndDate || formatDate(selectedDate));
                        setIsRepeatRangeModalOpen(true);
                      }
                    }}
                    className={`px-4 py-2 rounded-xl font-bold border transition-colors ${
                      isRepeatSaveEnabled
                        ? 'bg-yellow-300 text-[#0f172a] border-yellow-400 hover:bg-yellow-200'
                        : 'bg-transparent text-[#0f172a] border-[#0f172a] hover:bg-slate-100'
                    }`}
                  >
                    기간 반복입력
                  </button>
                  <button
                    onClick={() => {
                      setIsEditorOpen(false);
                      setIsRepeatRangeModalOpen(false);
                    }}
                    className="text-[#94a3b8] hover:text-[#1e293b]"
                  >
                    <X size={24} />
                  </button>
                </div>
              </div>
              <div className="p-6 space-y-6">
                <div>
                  <div className="text-lg font-bold text-[#3b82f6] mb-4">
                    [{activeDept.name}]
                  </div>
                  <RichTextEditor
                    value={editContent}
                    onChange={setEditContent}
                    placeholder="내용을 입력하세요..."
                  />
                  {editAttachments.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {editAttachments.map((attachment, idx) => (
                        <div key={`${attachment.file_name}-${idx}`} className="flex items-center justify-between bg-blue-50 px-4 py-2 rounded-lg border border-blue-100">
                          <div className="flex items-center gap-2 text-sm text-blue-700 font-medium min-w-0">
                            <FileText size={16} />
                            <span className="truncate max-w-[300px]">{attachment.file_name}</span>
                          </div>
                          <button
                            onClick={() => setEditAttachments((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-blue-400 hover:text-blue-600"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-3">
                  <button
                    onClick={() => {
                      setIsEditorOpen(false);
                      setIsRepeatRangeModalOpen(false);
                    }}
                    className="w-full px-6 py-3 rounded-xl font-bold border border-[#e2e8f0] text-[#64748b] hover:bg-[#f8fafc] transition-colors"
                  >
                    취소
                  </button>
                  <label className="block cursor-pointer">
                    <input 
                      type="file"
                      multiple
                      disabled={isRepeatSaveEnabled}
                      className="hidden" 
                      onChange={handleFileChange}
                    />
                    <div className={`w-full h-full px-6 py-3 rounded-xl font-bold border transition-colors flex items-center justify-center gap-2 text-center ${
                      isRepeatSaveEnabled
                        ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                        : 'bg-white text-[#0f172a] border-[#0f172a] hover:bg-slate-50'
                    }`}>
                      <Paperclip size={18} />
                      {isRepeatSaveEnabled ? (
                        <>
                          반복입력시
                          <br />
                          첨부불가
                        </>
                      ) : (
                        <span className="leading-snug">
                          첨부파일
                          <br />
                          (최대 3개
                          <br />
                          각 3MB)
                        </span>
                      )}
                    </div>
                  </label>
                  <button
                    onClick={handleDeleteSchedule}
                    disabled={isDeletingSchedule || isSavingSchedule}
                    className={`w-full px-6 py-3 rounded-xl font-bold transition-colors flex items-center justify-center gap-2 ${
                      isDeletingSchedule || isSavingSchedule
                        ? 'bg-red-300 text-white cursor-not-allowed'
                        : 'bg-red-500 text-white hover:bg-red-600'
                    }`}
                  >
                    <Trash2 size={18} />
                    {isDeletingSchedule ? '삭제 중...' : '삭제'}
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={isSavingSchedule || isDeletingSchedule}
                    className={`w-full px-6 py-3 rounded-xl font-bold transition-all shadow-lg flex items-center justify-center gap-2 ${
                      isSavingSchedule 
                        ? 'bg-blue-600 text-white scale-95' 
                        : 'bg-[#3b82f6] text-white hover:bg-[#2563eb] shadow-blue-100'
                    }`}
                  >
                    <Save size={18} className={isSavingSchedule ? 'animate-bounce' : ''} />
                    {isSavingSchedule ? '저장 중...' : '저장하기'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Repeat Range Modal */}
      <AnimatePresence>
        {isRepeatRangeModalOpen && isEditorOpen && activeDept && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl shadow-2xl border border-[#e2e8f0] w-full max-w-md overflow-hidden"
            >
              <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
                <h3 className="text-lg font-bold text-[#0f172a]">기간 반복입력</h3>
                <button
                  onClick={() => setIsRepeatRangeModalOpen(false)}
                  className="text-[#94a3b8] hover:text-[#1e293b]"
                >
                  <X size={22} />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <p className="text-sm text-[#64748b]">
                  시작일부터 종료일까지 같은 부서명으로 동일한 내용을 반복 저장합니다.
                </p>
                <div>
                  <label className="block text-sm font-bold text-[#475569] mb-2">시작일</label>
                  <input
                    type="date"
                    value={repeatStartDate}
                    onChange={(e) => setRepeatStartDate(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-[#475569] mb-2">종료일</label>
                  <input
                    type="date"
                    value={repeatEndDate}
                    onChange={(e) => setRepeatEndDate(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none"
                  />
                </div>
                <p className="text-xs text-[#64748b]">최대 2주(14일)까지 설정할 수 있습니다.</p>
                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsRepeatRangeModalOpen(false)}
                    className="flex-1 px-4 py-3 rounded-xl font-bold border border-[#e2e8f0] text-[#64748b] hover:bg-[#f8fafc] transition-colors"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmRepeatRange}
                    className="flex-1 px-4 py-3 rounded-xl font-bold bg-[#0f172a] text-white hover:bg-[#1e293b] transition-colors"
                  >
                    적용
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Repair Modal */}
      <AnimatePresence>
        {isRepairModalOpen && repairEditData && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl border border-[#e2e8f0] w-full max-w-lg overflow-hidden"
            >
              <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
                <div className="flex items-center gap-3">
                  <div className="bg-blue-50 p-2 rounded-xl text-blue-600">
                    <Wrench size={20} />
                  </div>
                  <h3 className="text-xl font-bold text-[#0f172a]">기자재 수리신청</h3>
                </div>
                <button onClick={() => { setIsRepairModalOpen(false); }} className="text-[#94a3b8] hover:text-[#1e293b]">
                  <X size={24} />
                </button>
              </div>
              
              <form onSubmit={handleSaveRepair} className="p-6 space-y-5">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                    <CalendarIcon size={14} />
                    날짜 선택
                  </label>
                  <input 
                    type="date"
                    required
                    value={repairEditData.date}
                    onChange={(e) => setRepairEditData({...repairEditData, date: e.target.value})}
                    className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] focus:border-transparent outline-none"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                    <FileText size={14} />
                    수리 내용
                  </label>
                  <textarea 
                    required
                    placeholder="수리가 필요한 내용을 입력하세요..."
                    value={repairEditData.content}
                    onChange={(e) => setRepairEditData({...repairEditData, content: e.target.value})}
                    className="w-full h-32 px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] focus:border-transparent outline-none resize-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                      <MapPin size={14} />
                      장소
                    </label>
                    <input 
                      type="text"
                      required
                      placeholder="예: 1층 교무실"
                      value={repairEditData.location}
                      onChange={(e) => setRepairEditData({...repairEditData, location: e.target.value})}
                      className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] focus:border-transparent outline-none"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                      <User size={14} />
                      신청자
                    </label>
                    <input 
                      type="text"
                      required
                      placeholder="이름 입력"
                      value={repairEditData.applicant}
                      onChange={(e) => setRepairEditData({...repairEditData, applicant: e.target.value})}
                      className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] focus:border-transparent outline-none"
                    />
                  </div>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => { setIsRepairModalOpen(false); }}
                    className="flex-1 px-6 py-3 rounded-xl font-bold border border-[#e2e8f0] text-[#64748b] hover:bg-[#f8fafc] transition-colors"
                  >
                    취소
                  </button>
                  {repairEditData.id && (
                    <button
                      type="button"
                      onClick={handleDeleteRepair}
                      disabled={isSavingRepair || isDeletingRepair}
                      className={`flex-1 px-6 py-3 rounded-xl font-bold transition-colors flex items-center justify-center gap-2 ${
                        isSavingRepair || isDeletingRepair
                          ? 'bg-red-300 text-white cursor-not-allowed'
                          : 'bg-red-500 text-white hover:bg-red-600'
                      }`}
                    >
                      <Trash2 size={18} />
                      {isDeletingRepair ? '삭제 중...' : '삭제'}
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={isSavingRepair || isDeletingRepair}
                    className={`flex-1 px-6 py-3 rounded-xl font-bold transition-all shadow-lg flex items-center justify-center gap-2 ${
                      isSavingRepair 
                        ? 'bg-blue-600 text-white scale-95' 
                        : 'bg-[#3b82f6] text-white hover:bg-[#2563eb] shadow-blue-100'
                    }`}
                  >
                    {isSavingRepair ? (
                      <>
                        <Save size={18} className="animate-bounce" />
                        저장 중...
                      </>
                    ) : (
                      <>
                        <Save size={18} />
                        저장하기
                      </>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Schedule Print Modal */}
      <AnimatePresence>
        {isSchedulePrintModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl shadow-2xl border border-[#e2e8f0] w-full max-w-3xl overflow-hidden"
            >
              <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
                <div className="flex items-center gap-3">
                  <div className="bg-slate-100 p-2 rounded-xl text-[#0f172a]">
                    <Printer size={20} />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-[#0f172a]">알림장 출력</h3>
                    <p className="text-sm text-[#64748b]">기간을 선택해 출력할 알림장 내용을 조회하세요.</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsSchedulePrintModalOpen(false)}
                  className="text-[#94a3b8] hover:text-[#1e293b]"
                >
                  <X size={24} />
                </button>
              </div>

              <div className="p-6 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-[#475569] mb-2">시작일</label>
                    <input
                      type="date"
                      value={printStartDate}
                      onChange={(e) => setPrintStartDate(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[#475569] mb-2">종료일</label>
                    <input
                      type="date"
                      value={printEndDate}
                      onChange={(e) => setPrintEndDate(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={handleFetchSchedulesForPrint}
                    disabled={isLoadingPrintSchedules}
                    className={`px-5 py-3 rounded-xl font-bold text-white transition-colors ${
                      isLoadingPrintSchedules ? 'bg-blue-400 cursor-not-allowed' : 'bg-[#3b82f6] hover:bg-[#2563eb]'
                    }`}
                  >
                    {isLoadingPrintSchedules ? '조회 중...' : '기간 조회'}
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintSchedulesByRange}
                    disabled={printSchedules.length === 0}
                    className={`px-5 py-3 rounded-xl font-bold transition-colors flex items-center gap-2 ${
                      printSchedules.length === 0
                        ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                        : 'bg-[#0f172a] text-white hover:bg-[#1e293b]'
                    }`}
                  >
                    <Printer size={16} />
                    출력하기
                  </button>
                </div>

                <div className="max-h-[380px] overflow-auto rounded-xl border border-[#e2e8f0] bg-slate-50/70">
                  {isLoadingPrintSchedules ? (
                    <div className="p-8 text-center text-[#64748b] text-sm">조회 중입니다...</div>
                  ) : printSchedules.length === 0 ? (
                    <div className="p-8 text-center text-[#94a3b8] text-sm">
                      {hasLoadedPrintSchedules ? '선택한 기간에 등록된 알림장이 없습니다.' : '기간을 선택하고 조회를 눌러 주세요.'}
                    </div>
                  ) : (
                    <div className="divide-y divide-[#e2e8f0]">
                      {printSchedules.map((item, idx) => (
                        <div key={`${item.date}-${item.dept_code}-${idx}`} className="p-4 bg-white">
                          <div className="flex flex-wrap items-center gap-2 mb-2">
                            <span className="text-xs font-bold text-[#3b82f6] bg-blue-50 px-2 py-1 rounded">
                              {item.date.replace(/-/g, '.')}
                            </span>
                            <span className="text-xs font-bold text-[#0f172a] bg-slate-100 px-2 py-1 rounded">
                              {item.dept_name}
                            </span>
                          </div>
                          {item.content ? (
                            <RichContent content={item.content} className="text-sm text-[#334155]" />
                          ) : (
                            <p className="text-sm text-[#334155]">-</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Repairer Note Modal */}
      <AnimatePresence>
        {isRepairerModalOpen && repairerTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl shadow-2xl border border-[#e2e8f0] w-full max-w-lg overflow-hidden"
            >
              <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
                <div className="flex items-center gap-3">
                  <div className="bg-emerald-50 p-2 rounded-xl text-emerald-600">
                    <MessageSquare size={20} />
                  </div>
                  <h3 className="text-xl font-bold text-[#0f172a]">수리자 조치 내용 입력(수리자만 작성)</h3>
                </div>
                <button
                  onClick={() => {
                    setIsRepairerModalOpen(false);
                    setRepairerTarget(null);
                    setRepairerNoteInput("");
                  }}
                  className="text-[#94a3b8] hover:text-[#1e293b]"
                >
                  <X size={24} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-sm text-slate-600">
                  <div><span className="font-semibold">신청일:</span> {repairerTarget.date.replace(/-/g, '.')}</div>
                  <div className="mt-1 truncate"><span className="font-semibold">내용:</span> {repairerTarget.content}</div>
                </div>
                <textarea
                  value={repairerNoteInput}
                  onChange={(e) => setRepairerNoteInput(e.target.value)}
                  placeholder="수리자 내용을 입력하세요..."
                  className="w-full h-36 px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none resize-none"
                />
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setIsRepairerModalOpen(false);
                      setRepairerTarget(null);
                      setRepairerNoteInput("");
                    }}
                    className="flex-1 px-6 py-3 rounded-xl font-bold border border-[#e2e8f0] text-[#64748b] hover:bg-[#f8fafc] transition-colors"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveRepairerNote}
                    disabled={isSavingRepairerNote}
                    className={`flex-1 px-6 py-3 rounded-xl font-bold text-white transition-colors ${
                      isSavingRepairerNote ? 'bg-emerald-400 cursor-not-allowed' : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    {isSavingRepairerNote ? '저장 중...' : '저장하기'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );

  if (view === 'repair') return (
    <div className="min-h-screen overflow-x-clip bg-[#f8fafc] text-[#1e293b] font-sans p-4 md:p-8 flex flex-col">
      <div className="max-w-7xl mx-auto flex-1 w-full min-w-0">
        {renderHeader('OGEUM NEST', () => setView('main'))}
        {renderRepairView()}
      </div>
      <footer className="mt-12 py-8 border-t border-[#e2e8f0]">
        <div className="max-w-7xl mx-auto flex items-center justify-center gap-6 text-sm font-medium text-[#64748b]">
          <button 
            onClick={() => setView('admin')}
            className="flex items-center gap-1.5 text-white hover:text-[#64748b] focus-visible:text-[#64748b] transition-colors group"
          >
            <Settings size={16} className="group-hover:rotate-45 transition-transform" />
            ADMIN SITE
          </button>
        </div>
      </footer>
      {renderModals()}
    </div>
  );

  // Password protection guard at render time
  if (!isEntryUnlocked) {
    return <PasswordGuard onUnlock={() => setIsEntryUnlocked(true)} />;
  }

  if (view === 'broadcast' || view === 'timetable' || view === 'letters') return (
    <div className="min-h-screen overflow-x-clip bg-[#f8fafc] text-[#1e293b] font-sans p-4 md:p-8 flex flex-col">
      <div className="max-w-7xl mx-auto flex-1 w-full min-w-0">
        {renderHeader('OGEUM NEST', () => setView('main'))}
        {view === 'broadcast' && <BroadcastView onClose={() => setView('main')} />}
        {view === 'timetable' && <TimetableView onClose={() => setView('main')} />}
        {view === 'letters' && <LettersView onClose={() => setView('main')} />}
      </div>
      <footer className="mt-12 py-8 border-t border-[#e2e8f0]">
        <div className="max-w-7xl mx-auto flex items-center justify-center gap-6 text-sm font-medium text-[#64748b]">
          <button
            onClick={() => setView('admin')}
            className="flex items-center gap-1.5 text-white hover:text-[#64748b] focus-visible:text-[#64748b] transition-colors group"
          >
            <Settings size={16} className="group-hover:rotate-45 transition-transform" />
            ADMIN SITE
          </button>
        </div>
      </footer>
    </div>
  );
  
  if (view === 'academic') {
    return (
      <div className="min-h-screen overflow-x-clip bg-[#f8fafc] text-[#1e293b] font-sans p-4 md:p-8 flex flex-col">
        <div className="max-w-7xl mx-auto flex-1 w-full min-w-0">
          {renderHeader('OGEUM NEST', () => setView('main'))}
          
          <div className="relative bg-white rounded-2xl shadow-sm border border-[#e2e8f0] p-8 mb-8">
            <button
              onClick={() => setView('main')}
              aria-label="홈으로"
              title="홈으로"
              className="absolute top-3 right-3 p-1.5 rounded-full text-[#94a3b8] hover:text-[#1e293b] hover:bg-slate-100 transition-colors"
            >
              <X size={18} />
            </button>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
              <div>
                <label className="block text-sm font-bold text-[#475569] mb-2">시작일</label>
                <input 
                  type="date" 
                  value={academicStartDate}
                  onChange={(e) => setAcademicStartDate(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none font-medium"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-[#475569] mb-2">종료일</label>
                <input 
                  type="date" 
                  value={academicEndDate}
                  onChange={(e) => setAcademicEndDate(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none font-medium"
                />
              </div>
            </div>
            <button 
              onClick={fetchAcademicCalendar}
              disabled={isLoadingAcademic}
              className="w-full bg-gradient-to-r from-[#4f46e5] to-[#9333ea] text-white py-4 rounded-xl font-black text-lg hover:opacity-90 transition-all shadow-lg shadow-indigo-100 disabled:opacity-50"
            >
              {isLoadingAcademic ? '조회 중...' : '학사일정 조회'}
            </button>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] overflow-hidden">
            <div className="bg-gradient-to-r from-[#3b82f6] to-[#8b5cf6] px-3 py-4 md:p-4 grid grid-cols-12 gap-2 md:gap-4 text-white font-bold">
              <div className="col-span-5 md:col-span-4 px-1 md:px-4">학사일자</div>
              <div className="col-span-7 md:col-span-8 px-1 md:px-4">행사명</div>
            </div>
            <div className="divide-y divide-[#f1f5f9]">
              {isLoadingAcademic ? (
                <div className="p-12 flex justify-center">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#3b82f6]"></div>
                </div>
              ) : academicSchedules.length === 0 ? (
                <div className="p-12 text-center text-[#64748b] font-medium">
                  조회된 학사일정이 없습니다.
                </div>
              ) : (
                academicSchedules.map((item, idx) => {
                  const dateStr = item.AA_YMD;
                  const academicDay = ['일', '월', '화', '수', '목', '금', '토'][
                    new Date(Number(dateStr.slice(0, 4)), Number(dateStr.slice(4, 6)) - 1, Number(dateStr.slice(6, 8))).getDay()
                  ];
                  const formattedDate = `${dateStr.slice(0, 4)}-${dateStr.slice(4, 6)}-${dateStr.slice(6, 8)}(${academicDay})`;
                  return (
                    <motion.div 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: idx * 0.05 }}
                      key={idx} 
                      className="grid grid-cols-12 gap-2 md:gap-4 px-3 md:px-5 py-3 hover:bg-slate-50 transition-colors"
                    >
                      <div className="col-span-5 md:col-span-4 px-1 md:px-4 font-bold text-[#0f172a] max-md:text-sm whitespace-nowrap">{formattedDate}</div>
                      <div className="col-span-7 md:col-span-8 px-1 md:px-4 font-medium text-[#334155]">{item.EVENT_NM}</div>
                    </motion.div>
                  );
                })
              )}
            </div>
          </div>
        </div>
        <footer className="mt-12 py-8 border-t border-[#e2e8f0]">
          <div className="max-w-7xl mx-auto flex items-center justify-center gap-6 text-sm font-medium text-[#64748b]">
            <button 
              onClick={() => setView('admin')}
              className="flex items-center gap-1.5 text-white hover:text-[#64748b] focus-visible:text-[#64748b] transition-colors group"
            >
              <Settings size={16} className="group-hover:rotate-45 transition-transform" />
              ADMIN SITE
            </button>
          </div>
        </footer>
        {renderModals()}
      </div>
    );
  }

  if (view === 'meal') {
    return (
      <div className="min-h-screen overflow-x-clip bg-[#f8fafc] text-[#1e293b] font-sans p-4 md:p-8 flex flex-col">
        <div className="max-w-7xl mx-auto flex-1 w-full min-w-0">
          {renderHeader('OGEUM NEST', () => setView('main'))}
          
          <div className="mb-8 flex items-end justify-between">
            <div>
              <h2 className="text-3xl font-black text-[#0f172a] mb-2 tracking-tight">금주의 급식</h2>
              <p className="text-[#64748b] font-medium">조회 결과 ({meals.length}건)</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="bg-white px-4 py-2 rounded-xl shadow-sm border border-[#e2e8f0] flex items-center gap-2 text-sm">
                <span className="text-[#64748b]">기준일:</span>
                <span className="font-bold text-[#0f172a]">{formatDate(selectedDate)}</span>
              </div>
              <button
                onClick={() => setView('main')}
                aria-label="홈으로"
                title="홈으로"
                className="p-1.5 rounded-full text-[#94a3b8] hover:text-[#1e293b] hover:bg-slate-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {isLoadingMeals ? (
            <div className="flex items-center justify-center min-h-[400px]">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#3b82f6]"></div>
            </div>
          ) : meals.length === 0 ? (
            <div className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] min-h-[400px] flex flex-col items-center justify-center p-12 text-center">
              <div className="bg-slate-50 p-6 rounded-full mb-4">
                <CalendarIcon size={48} className="text-slate-300" />
              </div>
              <p className="text-[#0f172a] text-xl font-bold mb-2">급식 정보가 없습니다.</p>
              <p className="text-[#64748b]">해당 주간의 급식 정보가 아직 등록되지 않았거나, 학교 측의 사정으로 정보가 제공되지 않을 수 있습니다.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {meals.map((meal, idx) => {
                const dateStr = meal.MLSV_YMD;
                const mealDay = ['일', '월', '화', '수', '목', '금', '토'][
                  new Date(Number(dateStr.slice(0, 4)), Number(dateStr.slice(4, 6)) - 1, Number(dateStr.slice(6, 8))).getDay()
                ];
                const formattedDate = `${dateStr.slice(0, 4)}년 ${dateStr.slice(4, 6)}월 ${dateStr.slice(6, 8)}일(${mealDay})`;
                const dishes = meal.DDISH_NM.split('<br/>').map((d: string) => d.replace(/\([0-9. ]+\)/g, '').trim()).filter((d: string) => d);

                return (
                  <motion.div 
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.1 }}
                    key={idx} 
                    className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] overflow-hidden flex flex-col"
                  >
                    <div className="bg-[#5c5ce0] p-4 flex items-center justify-between text-white">
                      <span className="font-bold">{formattedDate}</span>
                      <span className="bg-white/20 px-3 py-1 rounded-full text-xs font-bold">{meal.MMEAL_SC_NM}</span>
                    </div>
                    <div className="p-6 flex-1">
                      <ul className="space-y-1">
                        {dishes.map((dish: string, dIdx: number) => (
                          <li key={dIdx} className="flex items-start gap-2 text-[#475569] leading-snug">
                            <span className="text-[#5c5ce0] mt-0.5">•</span>
                            <span className="text-lg leading-snug font-medium">{dish}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="p-4 border-t border-[#f1f5f9] bg-[#fcfcfc]">
                      <div className="inline-block bg-slate-100 px-3 py-1 rounded-lg text-xs font-bold text-slate-500 border border-slate-200">
                        {meal.CAL_INFO}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
        <footer className="mt-12 py-8 border-t border-[#e2e8f0]">
          <div className="max-w-7xl mx-auto flex items-center justify-center gap-6 text-sm font-medium text-[#64748b]">
            <button 
              onClick={() => setView('admin')}
              className="flex items-center gap-1.5 text-white hover:text-[#64748b] focus-visible:text-[#64748b] transition-colors group"
            >
              <Settings size={16} className="group-hover:rotate-45 transition-transform" />
              ADMIN SITE
            </button>
          </div>
        </footer>
      </div>
    );
  }

  if (view === 'admin') {
    return (
      <div className="min-h-screen overflow-x-clip bg-[#f8fafc] text-[#1e293b] font-sans p-4 md:p-8">
        <div className="max-w-4xl mx-auto">
          <header className="mb-8 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <button 
                onClick={() => { setView('main'); setIsAdminLoggedIn(false); setAdminId(""); setAdminPw(""); setAdminToken(""); }} 
                className="p-2 hover:bg-white rounded-lg transition-colors border border-[#e2e8f0]"
              >
                <ChevronLeft size={24} />
              </button>
              <h1 className="text-3xl font-black tracking-tighter text-[#0f172a]">ADMIN SITE</h1>
            </div>
            {isAdminLoggedIn && (
              <button 
                onClick={() => { setIsAdminLoggedIn(false); setAdminToken(""); }}
                className="flex items-center gap-2 px-4 py-2 bg-red-50 text-red-600 rounded-xl font-bold hover:bg-red-100 transition-colors"
              >
                <LogOut size={18} />
                로그아웃
              </button>
            )}
          </header>

          {!isAdminLoggedIn ? (
            <div className="bg-white rounded-2xl shadow-xl border border-[#e2e8f0] p-8 max-w-md mx-auto">
              <div className="flex flex-col items-center mb-8">
                <div className="bg-blue-50 p-4 rounded-full mb-4">
                  <Lock size={32} className="text-[#3b82f6]" />
                </div>
                <h2 className="text-2xl font-bold text-[#0f172a]">관리자 로그인</h2>
              </div>
              <form onSubmit={handleAdminLogin} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-[#64748b] mb-1">Email</label>
                  <input
                    type="email"
                    autoComplete="username"
                    placeholder="admin@example.com"
                    value={adminId} 
                    onChange={(e) => setAdminId(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#64748b] mb-1">Password</label>
                  <input 
                    type="password" 
                    value={adminPw} 
                    onChange={(e) => setAdminPw(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none"
                  />
                </div>
                {error && <p className="text-red-500 text-sm font-medium">{error}</p>}
                <button 
                  type="submit" 
                  className="w-full bg-[#0f172a] text-white py-3 rounded-xl font-bold hover:bg-[#1e293b] transition-all shadow-lg"
                >
                  로그인
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Entry Password Settings */}
              <div className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] overflow-hidden">
                <div className="px-6 py-[9.5px] border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
                  <div className="flex items-center gap-3">
                    <div className="bg-blue-50 p-2 rounded-lg border border-blue-200">
                      <Lock size={20} className="text-blue-600" />
                    </div>
                    <h2 className="text-xl font-bold text-[#0f172a]">첫화면 진입 암호 설정</h2>
                  </div>
                </div>
                <div className="p-6 space-y-4">
                  <p className="text-[#64748b] text-sm mb-4">
                    첫화면에서 사이트 진입 시 요구할 암호를 설정합니다. 빈 값일 경우 암호가 없는 상태입니다.
                  </p>
                  <div>
                    <label className="block text-sm font-medium text-[#64748b] mb-2">진입 암호</label>
                    <input 
                      type="text" 
                      value={entryPassword} 
                      onChange={(e) => setEntryPassword(e.target.value)}
                      placeholder="암호를 입력하세요 (예: 1234)"
                      className="w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none"
                    />
                    <p className="text-xs text-[#94a3b8] mt-2">
                      • 암호를 설정하면 사이트 방문자가 첫 화면에서 이 암호를 입력해야 시작합니다<br/>
                      • 입력한 암호는 해당 브라우저에 저장되어 다시 입력할 필요가 없습니다<br/>
                      • 다른 브라우저에서는 새로 암호를 입력해야 합니다
                    </p>
                  </div>
                  <button 
                    onClick={handleSaveEntryPassword}
                    disabled={isSavingEntryPassword}
                    className={`w-full flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold transition-all shadow-lg ${
                      isSavingEntryPassword 
                        ? 'bg-blue-500 text-white scale-95' 
                        : 'bg-[#3b82f6] text-white hover:bg-[#2563eb] shadow-blue-100'
                    }`}
                  >
                    <Save size={20} className={isSavingEntryPassword ? 'animate-bounce' : ''} />
                    {isSavingEntryPassword ? '저장 중...' : '진입 암호 저장'}
                  </button>
                </div>
              </div>

              {/* 일정 내역 엑셀 다운로드 */}
              <AdminScheduleExport />

              {/* 기간별 일정 삭제 (첨부파일 포함) */}
              <AdminRangeDelete
                adminToken={adminToken}
                types={['schedules']}
                title="기간별 일정 삭제"
                description={<>기간을 골라 <b>기간 조회</b>로 입력된 일정을 확인한 뒤 삭제합니다. 공지사항·학생수를 포함해 기간 안에 입력된 모든 내역과 첨부파일이 삭제되며 되돌릴 수 없습니다.</>}
              />

              {/* 가정통신문 넘버링 시작번호 */}
              <LetterNumberSetting adminToken={adminToken} />
              <LetterCompletionPasswordSetting adminToken={adminToken} />

              <div className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] overflow-hidden">
                <div className="px-6 py-[9.5px] border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
                  <div className="flex items-center gap-3">
                    <div className="bg-red-50 p-2 rounded-lg border border-red-200">
                      <Trash2 size={20} className="text-red-600" />
                    </div>
                    <h2 className="text-xl font-bold text-[#0f172a]">첨부파일 일괄 삭제</h2>
                  </div>
                </div>
                <div className="p-6 space-y-4">
                  <p className="text-[#64748b] text-sm">
                    현재 컴퓨터의 오늘 날짜를 기준으로 7일 전(포함) 첨부파일을 Supabase에서 일괄 삭제합니다.
                  </p>
                  <button
                    onClick={handleBulkDeleteAttachments}
                    disabled={isBulkDeletingAttachments}
                    className={`w-full flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold transition-all shadow-lg ${
                      isBulkDeletingAttachments
                        ? 'bg-red-400 text-white scale-95'
                        : 'bg-red-600 text-white hover:bg-red-700 shadow-red-100'
                    }`}
                  >
                    <Trash2 size={20} className={isBulkDeletingAttachments ? 'animate-pulse' : ''} />
                    {isBulkDeletingAttachments ? '삭제 중...' : '첨부파일 일괄 삭제'}
                  </button>
                </div>
              </div>

              {/* 기간별 데이터 삭제 (수리신청·방송사용신청·가정통신문) */}
              <AdminRangeDelete adminToken={adminToken} />

              {/* Department Management */}
              <div className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] overflow-hidden">
                <div className="px-6 py-[9.5px] border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
                  <h2 className="text-xl font-bold text-[#0f172a]">부서 및 암호 관리</h2>
                  <button 
                    onClick={addDept}
                    className="flex items-center gap-2 px-4 py-2 bg-[#3b82f6] text-white rounded-xl font-bold hover:bg-[#2563eb] transition-colors"
                  >
                    <Plus size={18} />
                    부서 추가
                  </button>
                </div>
                <div className="p-6">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="text-left text-sm font-bold text-[#64748b] border-b border-[#e2e8f0]">
                          <th className="pb-4 px-2">암호 (Code)</th>
                          <th className="pb-4 px-2">부서명 (Name)</th>
                          <th className="pb-4 px-2 text-right">관리</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e2e8f0]">
                        {departments.map((dept, idx) => (
                          <tr key={idx} className="group">
                            <td className="py-4 px-2">
                              <input 
                                type="text" 
                                value={dept.code} 
                                onChange={(e) => updateDept(idx, 'code', e.target.value)}
                                className="w-24 px-3 py-2 rounded-lg border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none font-mono"
                              />
                            </td>
                            <td className="py-4 px-2">
                              <input 
                                type="text" 
                                value={dept.name} 
                                onChange={(e) => updateDept(idx, 'name', e.target.value)}
                                className="w-full px-3 py-2 rounded-lg border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none"
                              />
                            </td>
                            <td className="py-4 px-2 text-right">
                              <button 
                                onClick={() => removeDept(idx)}
                                className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              >
                                <Trash2 size={18} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-8 flex justify-end">
                    <button 
                      onClick={handleSaveDepartments}
                      disabled={isSavingDepts}
                      className={`flex items-center gap-2 px-8 py-3 rounded-xl font-bold transition-all shadow-lg ${
                        isSavingDepts 
                          ? 'bg-blue-500 text-white scale-95' 
                          : 'bg-[#0f172a] text-white hover:bg-[#1e293b]'
                      }`}
                    >
                      <Save size={20} className={isSavingDepts ? 'animate-bounce' : ''} />
                      {isSavingDepts ? '저장 중...' : '변경사항 저장'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
        {renderModals()}
      </div>
    );
  }

  return (
    <div className="min-h-screen overflow-x-clip bg-[#f8fafc] text-[#1e293b] font-sans p-4 md:p-8 flex flex-col">
      {/* 메인 화면은 넓은 레이아웃 (최대 1720px) — INFO 패널 텍스트가 줄바꿈되지 않도록 */}
      <div className="max-w-[1720px] mx-auto flex-1 w-full min-w-0">
        {renderHeader('OGEUM NEST')}

        {/* 비율: 캘린더 11 : 일정 38 : INFO 7 (기존 gap 32px 기준 폭).
            간격을 16px로 줄이면서 캘린더 폭은 그대로 두고, 남는 16px씩을 일정 칸과 INFO 칸이 왼쪽으로 넓혀 가져간다. */}
        <div className="grid grid-cols-1 lg:grid-cols-[calc((100%_-_64px)*11/56)_calc((100%_-_64px)*38/56_+_16px)_minmax(0,1fr)] gap-8 lg:gap-4">
          {/* Left: Calendar */}
          <div>
            <div className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] overflow-hidden">
              <div className="p-4 border-bottom border-[#e2e8f0] flex items-center justify-between bg-[#f1f5f9]">
                <h2 className="text-base font-semibold text-[#334155]">
                  {currentDate.getFullYear()}년 {currentDate.getMonth() + 1}월
                </h2>
                <div className="flex gap-1">
                  <button onClick={handlePrevMonth} className="p-1.5 hover:bg-white rounded-lg transition-colors border border-transparent hover:border-[#e2e8f0]">
                    <ChevronLeft size={18} />
                  </button>
                  <button onClick={handleNextMonth} className="p-1.5 hover:bg-white rounded-lg transition-colors border border-transparent hover:border-[#e2e8f0]">
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>
              
              <div className="p-4">
                <div className="grid grid-cols-7 mb-2">
                  {['일', '월', '화', '수', '목', '금', '토'].map((day, i) => (
                    <div key={day} className={`text-center text-[10px] font-bold uppercase tracking-wider mb-1 ${i === 0 ? 'text-red-500' : i === 6 ? 'text-blue-500' : 'text-[#94a3b8]'}`}>
                      {day}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {calendarDays.map((date, i) => {
                    if (!date) return <div key={`empty-${i}`} className="aspect-square" />;
                    
                    const isSelected = formatDate(date) === formatDate(selectedDate);
                    const isToday = formatDate(date) === formatDate(new Date());
                    
                    return (
                      <button
                        key={date.getTime()}
                        onClick={() => handleDateClick(date)}
                        className={`
                          aspect-square flex flex-col items-center justify-center rounded-lg transition-all relative group
                          ${isSelected ? 'bg-[#3b82f6] text-white shadow-md shadow-blue-200 z-10' : 'hover:bg-[#f1f5f9] text-[#475569]'}
                          ${isToday && !isSelected ? 'border-2 border-[#3b82f6] text-[#3b82f6] font-bold' : ''}
                        `}
                      >
                        <span className="text-xs font-medium">{date.getDate()}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3">
              <button
                onClick={handleOpenPasswordModal}
                className="col-span-2 bg-[#0f172a] text-white py-3 rounded-xl text-sm font-bold whitespace-nowrap hover:bg-[#1e293b] transition-all shadow-lg shadow-slate-200 flex items-center justify-center gap-1.5 group"
              >
                <Edit3 size={16} className="group-hover:scale-110 transition-transform" />
                입력 / 수정
              </button>
              <button
                onClick={handleOpenSchedulePrintModal}
                className="col-span-1 bg-white text-[#0f172a] py-3 rounded-xl text-sm font-bold whitespace-nowrap border-2 border-[#0f172a] hover:bg-slate-50 transition-all flex items-center justify-center gap-1.5"
              >
                <Printer size={16} />
                출력
              </button>
            </div>

            <div className="mt-6">
              <div className="flex items-center gap-2 mb-3 px-1">
                <Paperclip size={18} className="text-[#64748b]" />
                <h3 className="text-sm font-bold text-[#475569]">오늘의 첨부파일</h3>
              </div>
              <div className="space-y-2">
                {schedules.flatMap((s) => s.attachments || (s.file_name && s.file_data ? [{ file_name: s.file_name, file_data: s.file_data }] : [])).length === 0 ? (
                  <div className="p-4 bg-slate-50 border border-slate-100 rounded-xl text-center">
                    <p className="text-xs text-[#94a3b8]">첨부된 파일이 없습니다.</p>
                  </div>
                ) : (
                  schedules
                    .flatMap((schedule) => {
                      const attachments = schedule.attachments || (schedule.file_name && schedule.file_data
                        ? [{ file_name: schedule.file_name, file_data: schedule.file_data }]
                        : []);
                      return attachments.map((attachment) => ({
                        dept_name: schedule.dept_name,
                        file_name: attachment.file_name,
                        file_data: attachment.file_data,
                      }));
                    })
                    .map((item, idx) => (
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: idx * 0.1 }}
                      key={idx}
                      onClick={() => handleDownloadFile(item.file_data, item.file_name)}
                      title={item.file_name}
                      className="flex w-full min-w-0 overflow-hidden text-left items-center gap-3 p-3 bg-white border border-[#e2e8f0] rounded-xl hover:border-[#3b82f6] hover:shadow-sm transition-all group"
                    >
                      <div className="shrink-0 bg-blue-50 p-2 rounded-lg text-[#3b82f6] group-hover:bg-[#3b82f6] group-hover:text-white transition-colors">
                        <FileText size={16} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-[#0f172a] truncate">{item.file_name}</p>
                        <p className="text-[10px] text-[#64748b]">{item.dept_name}</p>
                      </div>
                      <Download size={14} className="shrink-0 text-[#94a3b8] group-hover:text-[#3b82f6]" />
                    </motion.button>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Right: Schedule Display */}
          <div>
            <div className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] min-h-[500px] flex flex-col">
              <div className="px-6 py-[9.5px] border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
                <div className="flex items-center gap-3">
                  <div className="bg-white p-2 rounded-lg border border-[#e2e8f0] shadow-sm">
                    <Clock size={20} className="text-[#3b82f6]" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-[#0f172a]">
                      {selectedDate.getFullYear()}.{selectedDate.getMonth() + 1}.{selectedDate.getDate()}
                      <span className="ml-2 text-sm font-normal text-[#64748b]">
                        ({['일', '월', '화', '수', '목', '금', '토'][selectedDate.getDay()]}요일)
                      </span>
                    </h2>
                  </div>
                </div>
              </div>

              <div className="flex-1 p-6 overflow-y-auto">
                {schedules.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-[#94a3b8] space-y-4">
                    <div className="bg-[#f1f5f9] p-6 rounded-full">
                      <CalendarIcon size={48} strokeWidth={1.5} />
                    </div>
                    <p className="text-lg">등록된 일정이 없습니다.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {schedules.map((item) => (
                      <motion.div 
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        key={item.dept_code} 
                        className="group"
                      >
                        <div className="flex items-center gap-2 mb-3">
                          <span className="text-sm font-bold text-[#3b82f6] bg-blue-50 px-2 py-1 rounded">
                            [{item.dept_name}]
                          </span>
                          <div className="h-px flex-1 bg-[#e2e8f0]" />
                        </div>
                        <RichContent
                          content={item.content}
                          className="pl-2 text-[#334155] leading-relaxed text-[16.2px]"
                        />
                        {(item.attachments && item.attachments.length > 0) || (item.file_name && item.file_data) ? (
                          <div className="mt-3 pl-2">
                            <div className="flex flex-wrap gap-2">
                              {(item.attachments || [{ file_name: item.file_name!, file_data: item.file_data! }]).map((attachment, idx) => (
                                <button
                                  key={`${attachment.file_name}-${idx}`}
                                  type="button"
                                  onClick={() => handleDownloadFile(attachment.file_data, attachment.file_name)}
                                  title={attachment.file_name}
                                  className="inline-flex max-w-full min-w-0 items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 transition-colors"
                                >
                                  <Download size={14} className="shrink-0" />
                                  <span className="min-w-0 truncate">{attachment.file_name}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right: INFO — 오른쪽 여백(스크롤바 쪽)으로 16px 더 넓힘 */}
          <div className="lg:-mr-4">
            <div className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] min-h-[500px] flex flex-col overflow-hidden">
              <div className="p-4 border-b border-[#e2e8f0] bg-[#f8fafc] flex items-center gap-2">
                <Users size={18} className="text-[#3b82f6]" />
                <h3 className="text-sm font-bold text-[#0f172a]">INFO</h3>
              </div>
              <div className="flex-1 p-4 overflow-y-auto">
                {isLoadingNotice ? (
                  <p className="text-sm text-[#94a3b8]">불러오는 중...</p>
                ) : noticeSchedule?.content ? (
                  <>
                    <RichContent
                      content={noticeSchedule.content}
                      className="text-[14px] leading-relaxed text-[#334155]"
                    />
                  </>
                ) : (
                  <p className="text-sm text-[#94a3b8]">등록된 학생수 정보가 없습니다.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <footer className="mt-12 py-8 border-t border-[#e2e8f0]">
        <div className="max-w-7xl mx-auto flex items-center justify-center gap-6 text-sm font-medium text-[#64748b]">
          <button 
            onClick={() => setView('admin')}
            className="flex items-center gap-1.5 text-white hover:text-[#64748b] focus-visible:text-[#64748b] transition-colors group"
          >
            <Settings size={16} className="group-hover:rotate-45 transition-transform" />
            ADMIN SITE
          </button>
        </div>
      </footer>

      {renderModals()}
    </div>
  );
}
