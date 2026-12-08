"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Instagram, BookOpen, ArrowRight } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { AppleButton } from "@/components/ui/apple/button";
import { InstagramTesterGuideModal } from "@/components/channels/instagram-connect-modal";
import type { InstagramTesterRequest } from "@/types/database";

interface InstagramTesterBannerProps {
  requests: InstagramTesterRequest[];
}

export const InstagramTesterBanner: React.FC<InstagramTesterBannerProps> = ({
  requests,
}) => {
  const [guideOpen, setGuideOpen] = useState(false);

  if (requests.length === 0) return null;

  const invited = requests.filter((r) => r.status === "invite_sent");
  const primary = invited[0] || requests[0];
  const handlesLabel = requests.map((r) => `@${r.instagram_username}`).join(", ");
  const hasInviteSent = invited.length > 0;

  return (
    <>
      <AlertBanner
        variant={hasInviteSent ? "success" : "warning"}
        title={
          hasInviteSent
            ? `Instagram Tester invite sent for ${handlesLabel}`
            : `Instagram Tester request submitted for ${handlesLabel}`
        }
        action={
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <AppleButton
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setGuideOpen(true)}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>How to Accept Request</span>
            </AppleButton>
            <Link href="/channels">
              <AppleButton size="sm">
                <Instagram className="w-3.5 h-3.5" />
                <span>Connect in Channels</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </AppleButton>
            </Link>
          </div>
        }
      >
        {hasInviteSent
          ? "Accept the tester invite in your Instagram app under Website Permissions, then click Connect in Channels. This notice disappears automatically once connected."
          : "Our admin team will send your Instagram Tester invite within a few hours. Once marked Invite Sent, accept it in Instagram and connect your account."}
      </AlertBanner>

      <InstagramTesterGuideModal
        isOpen={guideOpen}
        onClose={() => setGuideOpen(false)}
        username={primary.instagram_username}
        status={primary.status === "invite_sent" ? "invite_sent" : "pending_admin"}
        showGoToChannels={true}
      />
    </>
  );
};
