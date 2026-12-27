"use client";

import React, { useState } from "react";
import Link from "next/link";
import { BookOpen, ArrowRight } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { AppleButton } from "@/components/ui/apple/button";
import { PlatformIcon } from "@/components/ui/platform-icon";
import { FacebookTesterGuideModal } from "@/components/channels/facebook-connect-modal";
import { formatFacebookProfileDisplay } from "@/lib/meta/facebook-profile";
import type { FacebookTesterRequest } from "@/types/database";

interface FacebookTesterBannerProps {
  requests: FacebookTesterRequest[];
}

export const FacebookTesterBanner: React.FC<FacebookTesterBannerProps> = ({
  requests,
}) => {
  const [guideOpen, setGuideOpen] = useState(false);

  const active = requests.filter(
    (r) => r.status === "pending_admin" || r.status === "invite_sent"
  );
  if (active.length === 0) return null;

  const invited = active.filter((r) => r.status === "invite_sent");
  const pending = active.filter((r) => r.status === "pending_admin");
  const primary = invited[0] || pending[0];
  const hasInviteSent = invited.length > 0;
  const invitedLabel = invited
    .map((r) => formatFacebookProfileDisplay(r.facebook_profile_id))
    .join(", ");
  const pendingLabel = pending
    .map((r) => formatFacebookProfileDisplay(r.facebook_profile_id))
    .join(", ");
  const title = hasInviteSent
    ? pending.length > 0
      ? `Facebook Tester invite sent for ${invitedLabel} (${pending.length} pending)`
      : `Facebook Tester invite sent for ${invitedLabel}`
    : `Facebook Tester request submitted for ${pendingLabel}`;

  return (
    <>
      <AlertBanner
        variant={hasInviteSent ? "success" : "warning"}
        title={title}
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
                <PlatformIcon platform="facebook" variant="mono" className="w-3.5 h-3.5" />
                <span>Connect in Channels</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </AppleButton>
            </Link>
          </div>
        }
      >
        {hasInviteSent
          ? "Accept the tester invite on developers.facebook.com/requests or your Facebook notifications, then click Connect in Channels to link your Facebook Pages."
          : "Our admin team will send your Facebook Tester invite within a few hours. Once marked Invite Sent, accept it and connect your Facebook Pages."}
      </AlertBanner>

      <FacebookTesterGuideModal
        isOpen={guideOpen}
        onClose={() => setGuideOpen(false)}
        profileId={primary.facebook_profile_id}
        status={primary.status === "invite_sent" ? "invite_sent" : "pending_admin"}
        showGoToChannels={true}
      />
    </>
  );
};
