import {
  defaultShouldDehydrateQuery,
  dehydrate,
  HydrationBoundary,
  matchQuery,
} from "@tanstack/react-query";
import type { Metadata } from "next";
import { WidgetSettingsScreen } from "@/components/widget-settings/widget-settings-screen";
import { orpcServer } from "@/lib/orpc/server";
import { getQueryClient } from "@/lib/query/client";

export const metadata: Metadata = {
  title: "Home · MarshalDesk",
};

export default async function DashboardHomePage() {
  const queryClient = getQueryClient();
  await Promise.all([
    queryClient.prefetchQuery(orpcServer.knowledge.get.queryOptions()),
    queryClient.prefetchQuery(orpcServer.whatsapp.getStatus.queryOptions()),
  ]);
  const knowledgeKey = orpcServer.knowledge.key();
  const whatsappKey = orpcServer.whatsapp.getStatus.queryKey();

  return (
    // The layout already dehydrates the shared queries.
    <HydrationBoundary
      state={dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          defaultShouldDehydrateQuery(query) &&
          (matchQuery({ queryKey: knowledgeKey }, query) ||
            matchQuery({ queryKey: whatsappKey }, query)),
      })}
    >
      <WidgetSettingsScreen />
    </HydrationBoundary>
  );
}
