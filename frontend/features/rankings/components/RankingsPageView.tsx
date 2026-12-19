'use client';

import { currentMonth, type PublicPeriod } from "@/components/statistics/PublicDateFilter";
import { useState } from 'react';
import { IllustratedPageBanner } from '@/components/layout/IllustratedPageBanner';
import rankingsArt from '@/public/image/banners/rankings-spring.webp';
import { AuthorRankingsSection } from './AuthorRankingsSection';
import { StoryRankingsSection } from './StoryRankingsSection';

type RankingTarget = 'stories' | 'authors';

export function RankingsPageView() {
  const [period, setPeriod] = useState<PublicPeriod>(currentMonth);
  const [target, setTarget] = useState<RankingTarget>('stories');

  return (
    <div className="min-h-screen bg-paper pb-16">
      <div className="mx-auto max-w-7xl space-y-8 px-4 pt-8 sm:px-6 sm:pt-12 lg:px-8">
        <IllustratedPageBanner
          headingId="rankings-heading"
          label="Tuyển chọn từ cộng đồng StoryVN"
          title="Bảng xếp hạng"
          description="Tìm truyện được đọc nhiều nhất và những cây bút được theo dõi nhiều nhất. Chọn tiêu chí và khoảng thời gian bạn muốn khám phá."
          image={rankingsArt}
        />

        <div
          role="group"
          aria-label="Chọn loại bảng xếp hạng"
          className="flex gap-2 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white/90 p-2 shadow-sm sm:inline-flex"
        >
          {([
            ['stories', 'Xếp hạng truyện', 'Tác phẩm nổi bật'],
            ['authors', 'Xếp hạng tác giả', 'Những cây bút nổi bật'],
          ] as const).map(([key, label, hint]) => {
            const active = target === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setTarget(key)}
                className={`flex min-h-14 min-w-[190px] flex-1 items-center gap-3 rounded-xl px-4 py-2.5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 sm:flex-none ${
                  active
                    ? 'bg-slate-900 text-white shadow-md shadow-slate-900/15'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-base font-black ${active ? 'bg-white/10 text-sky-200' : 'bg-slate-100 text-slate-500'}`}>
                  {key === 'stories' ? '▤' : '✦'}
                </span>
                <span>
                  <span className="block whitespace-nowrap text-sm font-bold">{label}</span>
                  <span className={`mt-0.5 block whitespace-nowrap text-xs ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                    {hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {target === 'stories' ? <StoryRankingsSection period={period} onPeriodChange={setPeriod} /> : <AuthorRankingsSection period={period} onPeriodChange={setPeriod} />}
      </div>
    </div>
  );
}
