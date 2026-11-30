import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Copy, ExternalLink, GraduationCap, Users, X } from 'lucide-react';

/**
 * 시간표 조회
 * - 학급조회: NEIS 공식 API(misTimetable)로 주간 시간표 표시
 * - 교사조회: NEIS에 교사 데이터가 없어 컴시간 사이트로 연결
 */

const NEIS_KEY = '3aeace82f952472ab2151a44cf0e736b';
const ATPT_CODE = 'B10'; // 서울특별시교육청
const SCHOOL_CODE = '7130197'; // 오금중학교
const COMCIGAN_URL = 'http://www.xn--s39aqy283b66bj2x.kr/';
const COMCIGAN_SCHOOL_CODE = '55127';

/** 교시 시작 시각 (컴시간 기준) */
const PERIOD_TIMES: Record<number, string> = {
  1: '09:00',
  2: '09:55',
  3: '10:50',
  4: '11:45',
  5: '13:30',
  6: '14:25',
  7: '15:20',
};

const WEEKDAYS = ['월', '화', '수', '목', '금'];
const STORAGE_KEY = 'ogeum.timetable.class';

type NeisRow = { ALL_TI_YMD: string; GRADE: string; CLASS_NM: string; PERIO: string; ITRT_CNTNT: string };

const pad = (n: number) => String(n).padStart(2, '0');
const toYmd = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;

/** 기준 날짜가 속한 주의 월요일 (주말이면 다음 주 월요일) */
const getMonday = (base: Date) => {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const day = d.getDay();
  if (day === 6) d.setDate(d.getDate() + 2);
  else if (day === 0) d.setDate(d.getDate() + 1);
  else d.setDate(d.getDate() - (day - 1));
  return d;
};

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

const readStoredClass = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) || '';
  } catch {
    return '';
  }
};

type Props = { onClose: () => void };

const TimetableView: React.FC<Props> = ({ onClose }) => {
  const [tab, setTab] = useState<'class' | 'teacher'>('class');
  const [monday, setMonday] = useState(() => getMonday(new Date()));
  const [rows, setRows] = useState<NeisRow[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selectedClass, setSelectedClass] = useState(readStoredClass);
  const [copied, setCopied] = useState(false);

  const weekDates = useMemo(() => WEEKDAYS.map((_, i) => addDays(monday, i)), [monday]);
  const todayYmd = toYmd(new Date());

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setIsLoading(true);
      setLoadError('');
      try {
        const url =
          `https://open.neis.go.kr/hub/misTimetable?KEY=${NEIS_KEY}&Type=json&pIndex=1&pSize=1000` +
          `&ATPT_OFCDC_SC_CODE=${ATPT_CODE}&SD_SCHUL_CODE=${SCHOOL_CODE}` +
          `&TI_FROM_YMD=${toYmd(weekDates[0])}&TI_TO_YMD=${toYmd(weekDates[4])}`;
        const res = await fetch(url, { signal: controller.signal });
        const data = await res.json();
        const list: NeisRow[] = data?.misTimetable?.[1]?.row || [];
        setRows(list);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          console.error('Failed to fetch timetable', err);
          setLoadError('시간표를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
        }
      } finally {
        setIsLoading(false);
      }
    };
    load();
    return () => controller.abort();
  }, [weekDates]);

  // 학급 목록 (1-1, 1-2, ...)
  const classOptions = useMemo(() => {
    const set = new Set<string>(rows.map((r) => `${Number(r.GRADE)}-${Number(r.CLASS_NM)}`));
    return Array.from(set).sort((a: string, b: string) => {
      const [ga, ca] = a.split('-').map(Number);
      const [gb, cb] = b.split('-').map(Number);
      return ga === gb ? ca - cb : ga - gb;
    });
  }, [rows]);

  // 선택 학급이 없거나 목록에 없으면 첫 학급으로
  useEffect(() => {
    if (classOptions.length > 0 && !classOptions.includes(selectedClass)) {
      setSelectedClass(classOptions[0]);
    }
  }, [classOptions, selectedClass]);

  useEffect(() => {
    if (!selectedClass) return;
    try {
      localStorage.setItem(STORAGE_KEY, selectedClass);
    } catch {
      /* 저장 불가 환경은 무시 */
    }
  }, [selectedClass]);

  // [ymd][period] → 과목
  const grid = useMemo(() => {
    const map: Record<string, Record<number, string>> = {};
    if (!selectedClass) return map;
    const [grade, cls] = selectedClass.split('-').map(Number);
    for (const r of rows) {
      if (Number(r.GRADE) !== grade || Number(r.CLASS_NM) !== cls) continue;
      (map[r.ALL_TI_YMD] ||= {})[Number(r.PERIO)] = r.ITRT_CNTNT;
    }
    return map;
  }, [rows, selectedClass]);

  const maxPeriod = useMemo(() => {
    let max = 6;
    for (const day of Object.values(grid)) for (const p of Object.keys(day)) max = Math.max(max, Number(p));
    return Math.min(max, 8);
  }, [grid]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(COMCIGAN_SCHOOL_CODE);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      alert(`학교코드: ${COMCIGAN_SCHOOL_CODE}`);
    }
  };

  const [selGrade, selClass] = selectedClass ? selectedClass.split('-') : ['', ''];
  const weekLabel = `${weekDates[0].getMonth() + 1}.${weekDates[0].getDate()} ~ ${weekDates[4].getMonth() + 1}.${weekDates[4].getDate()}`;
  const isThisWeek = toYmd(monday) === toYmd(getMonday(new Date()));

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="bg-white rounded-3xl shadow-xl border border-[#e2e8f0] overflow-hidden">
        <div className="bg-[#0f172a] p-6 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-blue-500/20 p-2 rounded-xl">
              <CalendarDays size={24} className="text-blue-400" />
            </div>
            <div>
              <h2 className="text-xl font-bold whitespace-nowrap">시간표 조회</h2>
              <p className="text-xs text-slate-400 mt-1">학급 시간표는 교육청 NEIS 자료를 기준으로 표시합니다.</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors">
            <X size={24} />
          </button>
        </div>

        {/* 탭 */}
        <div className="px-6 pt-5 flex gap-2 border-b border-slate-100">
          {[
            { key: 'class' as const, label: '학급조회', icon: <GraduationCap size={18} /> },
            { key: 'teacher' as const, label: '교사조회', icon: <Users size={18} /> },
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-2 px-5 py-3 -mb-px rounded-t-xl font-bold text-sm border-b-2 transition-colors ${
                tab === t.key ? 'border-[#3b82f6] text-[#1d4ed8] bg-blue-50/60' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'class' ? (
          <div className="p-6 space-y-5">
            {/* 조회 조건 */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label className="text-sm font-bold text-slate-600">학급</label>
                <select
                  value={selectedClass}
                  onChange={(e) => setSelectedClass(e.target.value)}
                  disabled={classOptions.length === 0}
                  className="px-4 py-2.5 rounded-xl border border-[#e2e8f0] bg-white font-bold text-[#0f172a] focus:ring-2 focus:ring-[#3b82f6] outline-none min-w-[140px]"
                >
                  {classOptions.length === 0 && <option value="">학급 없음</option>}
                  {classOptions.map((c) => {
                    const [g, n] = c.split('-');
                    return (
                      <option key={c} value={c}>
                        {g}학년 {n}반
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setMonday(addDays(monday, -7))}
                  className="p-2.5 rounded-xl border border-[#e2e8f0] hover:bg-slate-50 transition-colors"
                  title="이전 주"
                >
                  <ChevronLeft size={18} />
                </button>
                <span className="min-w-[120px] text-center font-bold text-[#0f172a]">{weekLabel}</span>
                <button
                  onClick={() => setMonday(addDays(monday, 7))}
                  className="p-2.5 rounded-xl border border-[#e2e8f0] hover:bg-slate-50 transition-colors"
                  title="다음 주"
                >
                  <ChevronRight size={18} />
                </button>
                {!isThisWeek && (
                  <button
                    onClick={() => setMonday(getMonday(new Date()))}
                    className="px-3 py-2.5 rounded-xl text-sm font-bold text-[#3b82f6] hover:bg-blue-50 transition-colors"
                  >
                    이번 주
                  </button>
                )}
              </div>
            </div>

            {/* 시간표 */}
            <div className="rounded-2xl border border-[#e2e8f0] overflow-hidden">
              <div className="px-5 py-3 bg-[#f8fafc] border-b border-[#e2e8f0] text-center font-bold text-[#0f172a]">
                {selectedClass ? `${selGrade}학년 ${selClass}반 시간표` : '시간표'}
              </div>
              {loadError ? (
                <p className="py-16 text-center text-red-500">{loadError}</p>
              ) : isLoading ? (
                <p className="py-16 text-center text-slate-400">불러오는 중...</p>
              ) : rows.length === 0 ? (
                <p className="py-16 text-center text-slate-400">이 주에는 등록된 시간표가 없습니다. (방학·휴업일 등)</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full table-fixed border-collapse min-w-[640px]">
                    <thead>
                      <tr className="bg-slate-50">
                        <th className="w-[110px] py-3 text-xs font-bold text-slate-500 border-b border-r border-[#e2e8f0]">교시</th>
                        {weekDates.map((d, i) => {
                          const isToday = toYmd(d) === todayYmd;
                          return (
                            <th
                              key={i}
                              className={`py-3 text-sm font-bold border-b border-r last:border-r-0 border-[#e2e8f0] ${
                                isToday ? 'bg-[#3b82f6] text-white' : 'text-slate-600'
                              }`}
                            >
                              {WEEKDAYS[i]}({d.getDate()})
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: maxPeriod }, (_, idx) => idx + 1).map((period) => (
                        <tr key={period} className={period === 5 ? 'border-t-4 border-t-slate-100' : ''}>
                          <td className="py-3 text-center border-b border-r border-[#e2e8f0] bg-slate-50/60">
                            <div className="font-bold text-[#0f172a]">{period}교시</div>
                            {PERIOD_TIMES[period] && <div className="text-[11px] text-slate-400">{PERIOD_TIMES[period]}</div>}
                          </td>
                          {weekDates.map((d, i) => {
                            const ymd = toYmd(d);
                            const subject = grid[ymd]?.[period] || '';
                            const isMakeup = subject.startsWith('[보강]');
                            const name = subject.replace(/^\[보강\]/, '');
                            const isToday = ymd === todayYmd;
                            return (
                              <td
                                key={i}
                                className={`h-16 px-2 text-center border-b border-r last:border-r-0 border-[#e2e8f0] ${
                                  isToday ? 'bg-blue-50/70' : ''
                                }`}
                              >
                                {name && (
                                  <div className="flex flex-col items-center gap-1">
                                    <span className={`text-[15px] font-semibold leading-tight ${isToday ? 'text-[#1d4ed8]' : 'text-[#1e293b]'}`}>
                                      {name}
                                    </span>
                                    {isMakeup && (
                                      <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">보강</span>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <p className="text-xs text-slate-400">
              ※ 교육청(NEIS)에 등록된 시간표입니다. 당일 변경 사항은 늦게 반영되거나 다를 수 있습니다.
            </p>
          </div>
        ) : (
          <div className="p-8">
            <div className="max-w-xl mx-auto text-center space-y-6">
              <div className="mx-auto w-16 h-16 rounded-2xl bg-blue-50 text-[#3b82f6] flex items-center justify-center">
                <Users size={30} />
              </div>
              <div className="space-y-2">
                <h3 className="text-xl font-bold text-[#0f172a]">교사별 시간표는 컴시간에서 확인합니다</h3>
                <p className="text-sm text-slate-500">
                  교사 시간표는 교육청 공개 자료에 없어, 컴시간 교사시간표 사이트로 연결합니다.
                  <br />
                  처음 접속 시 아래 학교코드를 입력하고 [설정]을 누르세요.
                </p>
              </div>
              <div className="inline-flex items-center gap-3 px-5 py-3 rounded-2xl bg-slate-50 border border-[#e2e8f0]">
                <span className="text-sm text-slate-500 font-bold">학교코드</span>
                <span className="text-2xl font-black tracking-widest text-[#0f172a]">{COMCIGAN_SCHOOL_CODE}</span>
                <button
                  onClick={handleCopyCode}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-[#3b82f6] hover:bg-blue-50 transition-colors"
                >
                  <Copy size={14} />
                  {copied ? '복사됨' : '복사'}
                </button>
              </div>
              <div>
                <button
                  onClick={() => window.open(COMCIGAN_URL, '_blank', 'noopener,noreferrer')}
                  className="inline-flex items-center gap-2 bg-[#3b82f6] text-white px-8 py-3 rounded-xl font-bold hover:bg-[#2563eb] transition-all shadow-lg shadow-blue-100"
                >
                  <ExternalLink size={18} />
                  컴시간 교사시간표 열기
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default TimetableView;
