import React, { useState } from 'react';
import { Search, Trash2 } from 'lucide-react';
import { contentToPlainText } from './richText';

/**
 * 관리자: 기간을 조회한 뒤 그 기간의 데이터를 일괄 삭제
 * - 기자재 수리신청(신청일), 방송사용 신청(방송일자), 가정통신문(발행일) 기준
 * - 완료 여부와 관계없이 기간 안의 모든 건을 삭제
 */

export type TargetType = 'repairs' | 'broadcasts' | 'letters' | 'schedules';
type Row = Record<string, any>;

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n: number) => String(n).padStart(2, '0');
const toDateString = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const withWeekday = (value: string) => {
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime()) ? value : `${value.replace(/-/g, '.')}(${WEEKDAYS[d.getDay()]})`;
};

const TARGETS: Record<TargetType, {
  label: string;
  dateLabel: string;
  headers: string[];
  cells: (row: Row) => string[];
}> = {
  repairs: {
    label: '기자재 수리신청',
    dateLabel: '신청일',
    headers: ['신청일', '장소', '신청자', '내용'],
    cells: (r) => [withWeekday(r.date), r.location, r.applicant, r.content],
  },
  broadcasts: {
    label: '방송사용 신청',
    dateLabel: '방송일자',
    headers: ['방송일자', '교시', '부서 / 신청자', '행사명'],
    cells: (r) => [withWeekday(r.broadcast_date), r.period, `${r.dept_name} / ${r.applicant}`, r.event_name],
  },
  letters: {
    label: '가정통신문',
    dateLabel: '발행일',
    headers: ['발행일', '번호', '발행인', '제목'],
    cells: (r) => [withWeekday(r.issue_date), `${r.school_year}-${String(r.letter_no).padStart(3, '0')}`, r.publisher, r.title],
  },
  schedules: {
    label: '일정',
    dateLabel: '날짜',
    headers: ['날짜', '부서', '내용'],
    cells: (r) => [withWeekday(r.date), r.dept_name, contentToPlainText(r.content || '').replace(/\s+/g, ' ').trim()],
  },
};

type Props = {
  adminToken: string;
  /** 이 카드에서 고를 수 있는 삭제 대상 (1개면 선택 버튼 숨김) */
  types?: TargetType[];
  title?: string;
  description?: React.ReactNode;
};

const AdminRangeDelete: React.FC<Props> = ({
  adminToken,
  types = ['repairs', 'broadcasts', 'letters'],
  title = '기간별 데이터 삭제',
  description,
}) => {
  const today = new Date();
  const [type, setType] = useState<TargetType>(types[0]);
  const [startDate, setStartDate] = useState(toDateString(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [endDate, setEndDate] = useState(toDateString(today));
  // 조회 결과: 조회했던 대상/기간을 함께 기억해 그 범위만 삭제
  const [result, setResult] = useState<{ type: TargetType; start: string; end: string; rows: Row[] } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [message, setMessage] = useState('');

  const target = TARGETS[type];
  const resetResult = () => {
    setResult(null);
    setMessage('');
  };

  const handleSearch = async () => {
    if (!startDate || !endDate) return alert('시작일과 종료일을 모두 선택해 주세요.');
    if (startDate > endDate) return alert('시작일은 종료일보다 늦을 수 없습니다.');

    setIsLoading(true);
    resetResult();
    try {
      const res = await fetch(`/api/admin/range-data?type=${type}&start=${startDate}&end=${endDate}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(body)) {
        alert('조회 실패: ' + ((body && body.error) || `HTTP ${res.status}`));
        return;
      }
      setResult({ type, start: startDate, end: endDate, rows: body });
    } catch (err) {
      console.error('Failed to load range data', err);
      alert('조회 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!result || result.rows.length === 0) return;
    const { label, dateLabel } = TARGETS[result.type];
    const period = `${result.start.replace(/-/g, '.')} ~ ${result.end.replace(/-/g, '.')}`;
    const note = result.type === 'schedules' ? '첨부파일도 함께 삭제되며 되돌릴 수 없습니다.' : '완료된 건도 함께 삭제되며 되돌릴 수 없습니다.';
    if (!confirm(`[${label}] ${dateLabel} 기준 ${period} 기간의 ${result.rows.length}건을 모두 삭제합니다.\n${note}\n\n삭제하시겠습니까?`)) return;

    setIsDeleting(true);
    try {
      const res = await fetch('/api/admin/range-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ type: result.type, start: result.start, end: result.end }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.success) {
        alert('삭제 실패: ' + ((body && body.error) || `HTTP ${res.status}`));
        return;
      }
      setResult(null);
      setMessage(`[${label}] ${period} 기간의 ${body.deletedCount}건을 삭제했습니다.`);
      if (body.fileError) alert('내역은 삭제했지만 일부 첨부파일 정리에 실패했습니다: ' + body.fileError);
    } catch (err) {
      console.error('Failed to delete range data', err);
      alert('삭제 중 오류가 발생했습니다. 네트워크 연결을 확인해 주세요.');
    } finally {
      setIsDeleting(false);
    }
  };

  const inputClass = 'w-full px-4 py-3 rounded-xl border border-[#e2e8f0] focus:ring-2 focus:ring-[#3b82f6] outline-none';
  const shown = result ? TARGETS[result.type] : null;

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-[#e2e8f0] overflow-hidden">
      <div className="px-6 py-[9.5px] border-b border-[#e2e8f0] flex items-center justify-between bg-[#f8fafc]">
        <div className="flex items-center gap-3">
          <div className="bg-red-50 p-2 rounded-lg border border-red-200">
            <Trash2 size={20} className="text-red-600" />
          </div>
          <h2 className="text-xl font-bold text-[#0f172a]">{title}</h2>
        </div>
      </div>
      <div className="p-6 space-y-4">
        <p className="text-[#64748b] text-sm">
          {description ?? <>삭제할 항목과 기간을 골라 <b>기간 조회</b>로 내용을 확인한 뒤 삭제합니다. 완료 여부와 관계없이 기간 안의 모든 건이 삭제되며 되돌릴 수 없습니다.</>}
        </p>

        {types.length > 1 && (
        <div className="grid grid-cols-3 gap-2">
          {types.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setType(key);
                resetResult();
              }}
              className={`px-3 py-3 rounded-xl text-sm font-bold border transition-colors ${
                type === key
                  ? 'bg-[#0f172a] text-white border-[#0f172a]'
                  : 'bg-white text-[#475569] border-[#e2e8f0] hover:bg-slate-50'
              }`}
            >
              {TARGETS[key].label}
            </button>
          ))}
        </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-[#64748b] mb-2">시작일 ({target.dateLabel} 기준)</label>
            <input type="date" value={startDate} onChange={(e) => { setStartDate(e.target.value); resetResult(); }} className={inputClass} />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#64748b] mb-2">종료일 ({target.dateLabel} 기준)</label>
            <input type="date" value={endDate} onChange={(e) => { setEndDate(e.target.value); resetResult(); }} className={inputClass} />
          </div>
        </div>

        <button
          onClick={handleSearch}
          disabled={isLoading || isDeleting}
          className="w-full flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold bg-[#3b82f6] text-white hover:bg-[#2563eb] transition-all shadow-lg shadow-blue-100 disabled:opacity-60"
        >
          <Search size={20} />
          {isLoading ? '조회 중...' : '기간 조회'}
        </button>

        {message && <p className="text-sm font-medium text-emerald-700">{message}</p>}

        {result && shown && (
          <div className="space-y-3">
            <p className="text-sm font-bold text-[#334155]">
              [{shown.label}] 조회 결과 {result.rows.length}건
              {result.rows.some((r) => r.is_completed) && (
                <span className="ml-2 font-normal text-[#64748b]">(완료 {result.rows.filter((r) => r.is_completed).length}건 포함)</span>
              )}
            </p>
            {result.rows.length === 0 ? (
              <div className="p-4 bg-slate-50 border border-slate-100 rounded-xl text-center text-sm text-[#94a3b8]">
                선택한 기간에 데이터가 없습니다.
              </div>
            ) : (
              <div className="max-h-80 overflow-auto rounded-xl border border-[#e2e8f0]">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-[#f1f5f9] text-left text-[#475569]">
                    <tr>
                      {shown.headers.map((h) => (
                        <th key={h} className="px-3 py-2 font-bold whitespace-nowrap">{h}</th>
                      ))}
                      {result.type !== 'schedules' && <th className="px-3 py-2 font-bold whitespace-nowrap">상태</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e2e8f0] text-[#334155]">
                    {result.rows.map((row) => (
                      <tr key={row.id}>
                        {shown.cells(row).map((cell, i) => (
                          <td key={i} className={`px-3 py-2 ${i === shown.headers.length - 1 ? 'max-w-[320px] truncate' : 'whitespace-nowrap'}`} title={cell}>
                            {cell}
                          </td>
                        ))}
                        {result.type !== 'schedules' && <td className="px-3 py-2 whitespace-nowrap">{row.is_completed ? '완료' : '진행'}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {result.rows.length > 0 && (
              <button
                onClick={handleDelete}
                disabled={isDeleting}
                className={`w-full flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold transition-all shadow-lg ${
                  isDeleting ? 'bg-red-400 text-white scale-95' : 'bg-red-600 text-white hover:bg-red-700 shadow-red-100'
                }`}
              >
                <Trash2 size={20} className={isDeleting ? 'animate-pulse' : ''} />
                {isDeleting ? '삭제 중...' : `조회된 ${result.rows.length}건 삭제`}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminRangeDelete;
