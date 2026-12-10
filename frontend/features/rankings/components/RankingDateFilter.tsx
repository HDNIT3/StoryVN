'use client';

import type { StoryViewTimeFrame } from '@/features/stories';

export type RankingDateMode = 'recent' | 'day' | 'month' | 'year';

export function currentRankingDate(mode: Exclude<RankingDateMode, 'recent'>) {
  const date = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return mode === 'day' ? date : mode === 'month' ? date.slice(0, 7) : date.slice(0, 4);
}

interface RankingDateFilterProps {
  timeFrame: StoryViewTimeFrame;
  dateMode: RankingDateMode;
  selectedDate: string;
  author?: boolean;
  onPeriodChange: (period: StoryViewTimeFrame) => void;
  onDateChange: (mode: Exclude<RankingDateMode, 'recent'>, date: string) => void;
}

const control = 'min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700';

export function RankingDateFilter({ timeFrame, dateMode, selectedDate, author, onPeriodChange, onDateChange }: RankingDateFilterProps) {
  const year = currentRankingDate('year');
  return (
    <>
      <label className="flex flex-wrap items-center gap-2.5 text-sm font-medium text-slate-600">
        <span>Khoảng thời gian</span>
        <select aria-label={author ? 'Khoảng thời gian xếp hạng tác giả' : 'Thời gian xếp hạng'} value={dateMode === 'recent' ? timeFrame : ''} onChange={(event) => onPeriodChange(event.target.value as StoryViewTimeFrame)} className={control}>
          <option value="" disabled>Chọn khoảng</option>
          <option value="all">Tất cả</option>
          <option value="today">Hôm nay</option>
          <option value="week">7 ngày</option>
          <option value="month">30 ngày</option>
          <option value="year">365 ngày</option>
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-2.5 text-sm font-medium text-slate-600">
        <span>Chọn cụ thể</span>
        <select aria-label={author ? 'Kiểu lọc ngày tác giả' : 'Kiểu lọc ngày cụ thể'} value={dateMode === 'recent' ? '' : dateMode} onChange={(event) => {
          const mode = event.target.value as Exclude<RankingDateMode, 'recent'>;
          onDateChange(mode, currentRankingDate(mode));
        }} className={control}>
          <option value="" disabled>Chọn mốc</option>
          <option value="day">Ngày</option>
          <option value="month">Tháng</option>
          <option value="year">Năm</option>
        </select>
        {dateMode === 'month' ? (
          <div className="flex items-center gap-1" aria-label="Chọn tháng và năm xếp hạng">
            <select aria-label="Tháng xếp hạng" value={selectedDate.slice(5, 7)} onChange={(event) => onDateChange('month', `${selectedDate.slice(0, 4)}-${event.target.value}`)} className={control}>
              {Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')).map((month) => <option key={month} value={month}>{month}</option>)}
            </select>
            <span aria-hidden="true">/</span>
            <select aria-label="Năm xếp hạng" value={selectedDate.slice(0, 4)} onChange={(event) => onDateChange('month', `${event.target.value}-${selectedDate.slice(5, 7)}`)} className={control}>
              {Array.from({ length: Number(year) - 1999 }, (_, index) => String(Number(year) - index)).map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
        ) : dateMode !== 'recent' && (
          <input aria-label={`Chọn ${dateMode}`} type={dateMode === 'day' ? 'date' : 'number'} min={dateMode === 'year' ? '2000' : undefined} max={dateMode === 'year' ? year : undefined} value={selectedDate} onChange={(event) => onDateChange(dateMode, event.target.value)} className={`${control} w-40`} />
        )}
      </div>
    </>
  );
}
