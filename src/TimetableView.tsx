import React, { useState } from 'react';
import { CalendarDays, Copy, ExternalLink, GraduationCap, Users, X } from 'lucide-react';

/**
 * 시간표 조회
 * 급하게 바뀌는 시간표까지 정확히 보도록 컴시간 알리미(실시간)로 연결한다.
 * - 학급조회: 컴시간 학생시간표 (컴시간학생.kr)
 * - 교사조회: 컴시간 교사시간표 (컴시간교사.kr)
 */

const COMCIGAN_SCHOOL_CODE = '55127';
const LINKS = {
  class: 'http://www.xn--s39aj90b0nb2xw6xh.kr/', // 컴시간학생.kr
  teacher: 'http://www.xn--s39aqy283b66bj2x.kr/', // 컴시간교사.kr
};

type Props = { onClose: () => void };

const TimetableView: React.FC<Props> = ({ onClose }) => {
  const [copied, setCopied] = useState(false);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(COMCIGAN_SCHOOL_CODE);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      alert(`학교코드: ${COMCIGAN_SCHOOL_CODE}`);
    }
  };

  const openLink = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');

  const cards = [
    {
      key: 'teacher',
      title: '교사조회',
      desc: '선생님별 시간표를 확인합니다.',
      button: '컴시간 교사시간표 열기',
      icon: <Users size={30} />,
      url: LINKS.teacher,
    },
    {
      key: 'class',
      title: '학급조회',
      desc: '반별 시간표를 확인합니다.',
      button: '컴시간 학생시간표 열기',
      icon: <GraduationCap size={30} />,
      url: LINKS.class,
    },
  ];

  return (
    <div className="max-w-6xl mx-auto px-0 py-2 md:px-4 md:py-8">
      <div className="bg-white rounded-3xl shadow-xl border border-[#e2e8f0] overflow-hidden">
        <div className="bg-[#0f172a] p-4 md:p-6 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="bg-blue-500/20 p-2 rounded-xl">
              <CalendarDays size={24} className="text-blue-400" />
            </div>
            <div>
              <h2 className="text-xl font-bold whitespace-nowrap">시간표 조회</h2>
              <p className="text-xs text-slate-400 mt-1">컴시간 알리미의 실시간 시간표로 연결합니다. (당일 변경 사항 포함)</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors">
            <X size={24} />
          </button>
        </div>

        <div className="p-5 md:p-8 space-y-6 md:space-y-8">
          {/* 학교코드 안내 */}
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="text-sm text-slate-500">처음 접속하면 아래 학교코드를 입력하고 [설정]을 누르세요.</p>
            <div className="inline-flex items-center gap-2 md:gap-3 px-4 md:px-5 py-3 rounded-2xl whitespace-nowrap bg-slate-50 border border-[#e2e8f0]">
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
          </div>

          {/* 학급조회 / 교사조회 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-3xl mx-auto">
            {cards.map((card) => (
              <button
                key={card.key}
                onClick={() => openLink(card.url)}
                className="group text-left rounded-3xl border border-[#e2e8f0] bg-white p-5 md:p-7 hover:border-[#3b82f6] hover:shadow-lg hover:shadow-blue-50 transition-all"
              >
                <div className="w-14 h-14 rounded-2xl bg-blue-50 text-[#3b82f6] flex items-center justify-center group-hover:bg-[#3b82f6] group-hover:text-white transition-colors">
                  {card.icon}
                </div>
                <h3 className="mt-5 text-xl font-bold text-[#0f172a]">{card.title}</h3>
                <p className="mt-1 text-sm text-slate-500">{card.desc}</p>
                <span className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-[#3b82f6]">
                  <ExternalLink size={16} />
                  {card.button}
                </span>
              </button>
            ))}
          </div>

          <p className="text-center text-sm text-slate-500 md:whitespace-nowrap">
            ※ 새 탭에서 컴시간 알리미가 열립니다. '이 사이트는 보안 연결을 지원하지 않습니다.' 라고 하면서 컴시간이 바로 열리지 않는 경우 👉[사이트로 이동] 버튼을 클릭하시면 이동됩니다.
          </p>
        </div>
      </div>
    </div>
  );
};

export default TimetableView;
