import React, { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { contentToPlainText } from './richText';

/**
 * 관리자: 기간을 지정해 일정(알림장) 입력 내역을 엑셀로 다운로드
 * 정렬: 날짜순 → 부서암호(부서코드)순
 */

const NOTICE_DEPT_CODE = '015'; // 공지사항(학생수, INFO)은 일정이 아니므로 제외
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const pad = (n: number) => String(n).padStart(2, '0');
const toDateString = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const withWeekday = (value: string) => {
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime()) ? value : `${value.replace(/-/g, '.')}(${WEEKDAYS[d.getDay()]})`;
};
const formatDateTime = (value?: string | null) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${toDateString(d).replace(/-/g, '.')} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

type ScheduleRow = {
  date: string;
  dept_code: string;
  dept_name: string;
  content: string;
  updated_at?: string | null;
  attachments?: { file_name: string }[];
  file_name?: string | null;
};

const AdminScheduleExport: React.FC = () => {
  const today = new Date();
  const [startDate, setStartDate] = useState(toDateString(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [endDate, setEndDate] = useState(toDateString(today));
  const [isExporting, setIsExporting] = useState(false);
  const [lastResult, setLastResult] = useState('');

  const handleExport = async () => {
    if (!startDate || !endDate) return alert('시작일과 종료일을 모두 선택해 주세요.');
    if (startDate > endDate) return alert('시작일은 종료일보다 늦을 수 없습니다.');

    setIsExporting(true);
    setLastResult('');
    try {
      const res = await fetch(`/api/schedules?start=${startDate}&end=${endDate}`);
      const body = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(body)) {
        alert('불러오기 실패: ' + ((body && body.error) || `HTTP ${res.status}`));
        return;
      }

      const rows = (body as ScheduleRow[])
        .filter((r) => r.dept_code !== NOTICE_DEPT_CODE)
        .sort((a, b) =>
          a.date === b.date
            ? a.dept_code.localeCompare(b.dept_code, 'ko', { numeric: true })
            : a.date.localeCompare(b.date),
        );

      if (rows.length === 0) {
        alert('해당 기간에 입력된 일정이 없습니다.');
        return;
      }

      const XLSX = await import('xlsx');
      const sheetRows = rows.map((r, i) => {
        const attachmentNames = (r.attachments && r.attachments.length > 0
          ? r.attachments.map((a) => a.file_name)
          : r.file_name
            ? [r.file_name]
            : []
        ).join(', ');
        return {
          번호: i + 1,
          날짜: withWeekday(r.date),
          부서암호: r.dept_code,
          부서명: r.dept_name,
          내용: contentToPlainText(r.content),
          첨부파일: attachmentNames,
          최종수정: formatDateTime(r.updated_at),
        };
      });

      const worksheet = XLSX.utils.json_to_sheet(sheetRows);
      worksheet['!cols'] = [{ wch: 6 }, { wch: 16 }, { wch: 10 }, { wch: 16 }, { wch: 80 }, { wch: 30 }, { wch: 18 }];
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, '일정내역');
      const fileName = `일정내역_${startDate.replace(/-/g, '')}-${endDate.replace(/-/g, '')}.xlsx`;
      XLSX.writeFile(workbook, fileName);
      setLastResult(`${rows.length}건을 ${fileName} 파일로 저장했습니다.`);
    } catch (err) {
      console.error('Failed to export schedules', err);
      alert('엑셀 저장 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.');
    } finally {
      setIsExporting(false);
    }
  };

  const inputClass = 'w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none';

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] overflow-hidden">
      <div className="p-6 border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
        <div className="flex items-center gap-3">
          <div className="bg-emerald-50 p-2 rounded-lg border border-emerald-200">
            <FileSpreadsheet size={20} className="text-emerald-600" />
          </div>
          <h2 className="text-xl font-bold text-[#0f172a]">일정 내역 엑셀 다운로드</h2>
        </div>
      </div>
      <div className="p-6 space-y-4">
        <p className="text-[#64748b] text-sm">
          지정한 기간에 부서별로 입력된 일정을 <b>날짜순 → 부서암호순</b>으로 정리해 엑셀로 내려받습니다. (공지사항·학생수 제외, 서식은 빼고 글자만 저장)
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-[#64748b] mb-2">시작일</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#64748b] mb-2">종료일</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} />
          </div>
        </div>
        {lastResult && <p className="text-sm text-emerald-700">{lastResult}</p>}
        <button
          onClick={handleExport}
          disabled={isExporting}
          className={`w-full flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold transition-all shadow-lg ${
            isExporting ? 'bg-emerald-500 text-white scale-95' : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-100'
          }`}
        >
          <Download size={20} />
          {isExporting ? '준비 중...' : '엑셀 다운로드'}
        </button>
      </div>
    </div>
  );
};

export default AdminScheduleExport;
