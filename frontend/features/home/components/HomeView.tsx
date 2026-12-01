"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  storyService,
  storyKeys,
  type PaginatedRecentStories,
  type FilteredStoryItem,
} from "@/features/stories";
import type { AuthorListItem } from "@/features/author";
import { FeaturedStory, FeaturedAuthors, HomeRanking, HomeBooks, LatestChapters } from "./HomeShowcase";
import { HomeRecommendationsSection } from "./HomeRecommendationsSection";
import { HomeOffers } from "./HomeOffers";
import { useRecommendations } from '@/features/stories/queries/useRecommendations';

export interface HomeViewInitialData {
  latestUpdatedData?: PaginatedRecentStories;
  newestStories?: FilteredStoryItem[];
  featuredAuthors?: AuthorListItem[];
}

export function HomeView({
  initialData,
}: {
  initialData?: HomeViewInitialData;
} = {}) {
  const recommendations = useRecommendations();

  const { data: latestUpdatedData, isLoading: isLoadingLatest, isError: isLatestError, refetch: refetchLatest } = useQuery({
    queryKey: storyKeys.latestUpdated({ limit: 12 }),
    queryFn: async () => {
      const res = await storyService.getLatestUpdated({ limit: 12 });
      return res.data;
    },
    initialData: initialData?.latestUpdatedData,
  });

  const { data: newestStories = [], isLoading: isLoadingNewest, isError: isNewestError, refetch: refetchNewest } = useQuery({
    queryKey: storyKeys.filtered({ sortBy: "published", limit: 10 }),
    queryFn: async () => {
      const res = await storyService.getStories({ sortBy: "published", limit: 10 });
      return res.data?.items || [];
    },
    initialData: initialData?.newestStories,
  });

  const latestStories = latestUpdatedData?.items || [];
  const hasPersonalizedStories = Boolean(recommendations.data?.personalized && recommendations.data.items.length);
  const heroStories = hasPersonalizedStories
    ? recommendations.data!.items.slice(0, 5)
    : newestStories.slice(0, 5);

  return (
    <div className="story-home">
      <div className="story-home-top">
        <FeaturedStory stories={heroStories} isLoading={!heroStories.length && isLoadingNewest} personalized={hasPersonalizedStories} />
        <HomeRanking />
      </div>
      <FeaturedAuthors initialAuthors={initialData?.featuredAuthors} />
      <HomeRecommendationsSection recommendations={recommendations} />
      <div className="story-home-bottom">
        <HomeBooks stories={newestStories} isLoading={isLoadingNewest} isError={isNewestError} onRetry={() => void refetchNewest()} />
        <LatestChapters stories={latestStories} isLoading={isLoadingLatest} isError={isLatestError} onRetry={() => void refetchLatest()} />
      </div>
      <HomeOffers />
    </div>
  );
}
