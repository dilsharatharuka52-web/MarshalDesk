import type { Channel } from "@marshaldesk/shared";
import { GlobeIcon, MessageCircleIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Small label that tells a widget conversation from a WhatsApp one. */
export function ChannelBadge({
  channel,
  className,
}: {
  channel: Channel;
  className?: string;
}) {
  return (
    <Badge variant="outline" className={cn("gap-1", className)}>
      {channel === "whatsapp" ? (
        <MessageCircleIcon aria-hidden />
      ) : (
        <GlobeIcon aria-hidden />
      )}
      {channel === "whatsapp" ? "WhatsApp" : "Web"}
    </Badge>
  );
}
