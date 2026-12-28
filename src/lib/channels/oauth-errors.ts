export interface ChannelConnectionErrorInfo {
  title: string;
  message: string;
  actionLabel?: string;
  actionHref?: string;
  showFacebookTip: boolean;
}

const CHANNEL_ERROR_MAP: Record<string, ChannelConnectionErrorInfo> = {
  youtube_no_channel: {
    title: "No YouTube channel found on this Google account",
    message:
      "The Google account (or Brand Account) you selected does not have a YouTube channel yet. Create a YouTube channel first, then return here and click Add YouTube.",
    actionLabel: "Create YouTube Channel",
    actionHref: "https://www.youtube.com/create_channel",
    showFacebookTip: false,
  },
  youtube_channel_suspended: {
    title: "YouTube channel suspended",
    message:
      "Google reported that the selected YouTube channel is currently suspended and cannot be linked. Check your YouTube Studio notifications or choose another channel.",
    showFacebookTip: false,
  },
  youtube_account_closed: {
    title: "YouTube account closed or deleted",
    message:
      "The selected Google/YouTube account appears to be closed or deleted. Sign in with an active Google account that owns a YouTube channel.",
    showFacebookTip: false,
  },
  youtube_api_disabled: {
    title: "YouTube API is not enabled",
    message:
      "The YouTube Data API v3 is disabled in this app's Google Cloud project. Contact the administrator to enable YouTube Data API v3 and retry.",
    showFacebookTip: false,
  },
  youtube_insufficient_permissions: {
    title: "YouTube permissions were not granted",
    message:
      "Click Add YouTube again and keep all YouTube permission checkboxes enabled (especially channel view and upload access) on Google's consent screen.",
    showFacebookTip: false,
  },
  youtube_quota_exceeded: {
    title: "YouTube API quota or rate limit reached",
    message:
      "Google temporarily blocked channel lookups because the YouTube API quota or rate limit was reached. Please wait a bit or retry after the daily quota reset.",
    showFacebookTip: false,
  },
  youtube_token_expired: {
    title: "Google authorization expired",
    message:
      "The sign-in authorization code expired or was already used. Click Add YouTube and complete the Google sign-in promptly.",
    showFacebookTip: false,
  },
  youtube_redirect_uri_mismatch: {
    title: "Google OAuth callback URL mismatch",
    message:
      "The OAuth redirect URI does not match the Google Cloud Console configuration. Contact the administrator to verify Authorized Redirect URIs.",
    showFacebookTip: false,
  },
  youtube_oauth_misconfigured: {
    title: "YouTube OAuth is not configured properly",
    message:
      "The server's Google OAuth client credentials are missing or invalid. Contact the administrator to check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
    showFacebookTip: false,
  },
  youtube_save_failed: {
    title: "Could not save YouTube channel",
    message:
      "Google authorized your channel, but saving the connection failed on our server. Please try Add YouTube again in a moment.",
    showFacebookTip: false,
  },
  youtube_token_exchange_failed: {
    title: "Could not complete Google sign-in",
    message:
      "Your Google authorization expired or could not be verified. Click Add YouTube and complete the sign-in flow again.",
    showFacebookTip: false,
  },
  youtube_profile_fetch_failed: {
    title: "Could not load YouTube channel details",
    message:
      "Google authorized your account, but we could not retrieve your channel profile. Ensure the selected Google account has an active YouTube channel and try Add YouTube again.",
    showFacebookTip: false,
  },
  youtube_connect_failed: {
    title: "YouTube channel connection failed",
    message:
      "Something went wrong while finishing your YouTube connection. Confirm your Google account has a YouTube channel and try Add YouTube again.",
    showFacebookTip: false,
  },
  google_access_denied: {
    title: "YouTube connection cancelled",
    message:
      "You cancelled or denied access on Google's permission screen (or your Google account is not on the app's Test Users list while in Testing mode). Click Add YouTube to try again.",
    showFacebookTip: false,
  },
  google_org_internal: {
    title: "Google app restricted to organization",
    message:
      "This Google Cloud OAuth app is currently set to Internal access only. Contact the administrator to switch the OAuth consent screen to External.",
    showFacebookTip: false,
  },
  google_redirect_uri_mismatch: {
    title: "Google OAuth callback URL mismatch",
    message:
      "The OAuth callback URL does not match the Authorized Redirect URIs in Google Cloud Console. Contact the administrator.",
    showFacebookTip: false,
  },
  google_temporarily_unavailable: {
    title: "Google sign-in temporarily unavailable",
    message:
      "Google returned a temporary service error. Please wait a moment and click Add YouTube again.",
    showFacebookTip: false,
  },
  google_server_error: {
    title: "Google sign-in error",
    message:
      "Google encountered an unexpected server error during sign-in. Please wait a moment and try Add YouTube again.",
    showFacebookTip: false,
  },
  oauth_init_failed: {
    title: "Could not start OAuth connection",
    message:
      "The platform OAuth credentials may not be configured yet. Please check your environment setup or contact an administrator.",
    showFacebookTip: false,
  },
  meta_oauth_init_failed: {
    title: "Could not start Meta connection",
    message:
      "Facebook/Instagram OAuth credentials may not be configured yet. Please check your environment setup or contact an administrator.",
    showFacebookTip: true,
  },
  facebook_oauth_callback_failed: {
    title: "Facebook Page connection failed",
    message:
      "We could not complete your Facebook Page connection. Confirm your tester invite is accepted and that your Facebook profile manages at least one Page, then try again.",
    showFacebookTip: true,
  },
  facebook_access_denied: {
    title: "Facebook connection cancelled",
    message:
      "You cancelled or denied permissions on Facebook. Click Add Facebook when you are ready to reconnect.",
    showFacebookTip: true,
  },
  facebook_user_denied: {
    title: "Facebook connection cancelled",
    message:
      "You cancelled or denied permissions on Facebook. Click Add Facebook when you are ready to reconnect.",
    showFacebookTip: true,
  },
  instagram_oauth_callback_failed: {
    title: "Instagram connection failed",
    message:
      "We could not complete your Instagram connection. Confirm your tester invite is accepted and that you selected a Business or Creator Instagram account during login.",
    showFacebookTip: true,
  },
  instagram_access_denied: {
    title: "Instagram connection cancelled",
    message:
      "You cancelled or denied permissions on Instagram/Meta. Click Add Instagram when you are ready to reconnect.",
    showFacebookTip: true,
  },
  instagram_user_denied: {
    title: "Instagram connection cancelled",
    message:
      "You cancelled or denied permissions on Instagram/Meta. Click Add Instagram when you are ready to reconnect.",
    showFacebookTip: true,
  },
  meta_access_denied: {
    title: "Meta connection cancelled",
    message:
      "You cancelled or denied permissions on Meta. Retry when you are ready to reconnect.",
    showFacebookTip: true,
  },
  meta_user_denied: {
    title: "Meta connection cancelled",
    message:
      "You cancelled or denied permissions on Meta. Retry when you are ready to reconnect.",
    showFacebookTip: true,
  },
  no_pages_or_instagram_found: {
    title: "No Facebook Pages or Instagram accounts found",
    message:
      "No eligible Facebook Pages or linked Instagram Professional accounts were returned. Verify you selected your Pages/accounts inside the Meta permission prompt and try again.",
    showFacebookTip: true,
  },
  meta_callback_failed: {
    title: "Meta account connection failed",
    message:
      "Something went wrong while completing your Facebook/Instagram connection. Please verify your tester status and try again.",
    showFacebookTip: true,
  },
  missing_code_or_state: {
    title: "Incomplete OAuth callback",
    message:
      "Required authorization parameters were missing. Please start the connection again using the buttons above.",
    showFacebookTip: false,
  },
  csrf_state_mismatch: {
    title: "Connection session expired",
    message:
      "The security check did not match your current browser session or took too long. Click the connect button again in the same tab.",
    showFacebookTip: false,
  },
  unauthenticated: {
    title: "Sign in required",
    message:
      "Your session expired before the channel could be linked. Please sign in again and retry.",
    showFacebookTip: false,
  },
  account_restricted: {
    title: "Account access restricted",
    message:
      "Your Social-Hub account is not currently permitted to connect channels. Check your account status or contact an administrator.",
    showFacebookTip: false,
  },
  channel_connect_failed: {
    title: "Channel connection failed",
    message:
      "We could not finish connecting that channel. If connecting YouTube, make sure the Google account already has a YouTube channel created. If connecting Facebook or Instagram, make sure your tester invite is accepted.",
    showFacebookTip: true,
  },
};

const ALLOWED_LEGACY_MESSAGES: Record<string, ChannelConnectionErrorInfo> = {
  "Too many OAuth callback attempts. Please wait a moment.": {
    title: "Too many connection attempts",
    message: "Too many OAuth callback attempts were received. Please wait a moment and try again.",
    showFacebookTip: false,
  },
  "Too many channel connection attempts. Please wait a moment.": {
    title: "Too many connection attempts",
    message: "Too many channel connection attempts were started. Please wait a moment and try again.",
    showFacebookTip: false,
  },
  "No Facebook Pages found. Ensure your Facebook account manages at least one Page.": {
    title: "No Facebook Pages found",
    message:
      "No Facebook Pages were returned. Ensure the Facebook profile you logged into manages at least one Facebook Page, then try again.",
    showFacebookTip: true,
  },
  "No Instagram account could be discovered for this token. Please ensure that when the Meta dialog opens, you open the Instagram account dropdown and select your Instagram Creator/Business account.": {
    title: "No Instagram account selected",
    message:
      "No Instagram account could be discovered for this login. When the Meta dialog opens, expand the Instagram account dropdown and select your Creator or Business account.",
    showFacebookTip: true,
  },
};

/**
 * Resolves OAuth callback `?error=` query values into safe, actionable user messages.
 * Unknown arbitrary query strings are never echoed verbatim (prevents error-banner spoofing).
 */
export function resolveChannelConnectionError(
  rawError: string
): ChannelConnectionErrorInfo {
  const key = (rawError || "").trim();

  if (Object.prototype.hasOwnProperty.call(CHANNEL_ERROR_MAP, key)) {
    return CHANNEL_ERROR_MAP[key];
  }

  if (Object.prototype.hasOwnProperty.call(ALLOWED_LEGACY_MESSAGES, key)) {
    return ALLOWED_LEGACY_MESSAGES[key];
  }

  if (key.startsWith("google_")) {
    return {
      title: "Google / YouTube connection failed",
      message:
        "Google returned an authorization error. Verify your Google account has a YouTube channel and try Add YouTube again.",
      showFacebookTip: false,
    };
  }

  if (
    key.startsWith("facebook_") ||
    key.startsWith("instagram_") ||
    key.startsWith("meta_")
  ) {
    return {
      title: "Meta connection failed",
      message:
        "Meta returned an authorization error. Verify your tester invite is accepted and retry connecting.",
      showFacebookTip: true,
    };
  }

  return {
    title: "Channel connection failed",
    message:
      "We could not connect that channel. Please try again using the buttons above.",
    showFacebookTip: false,
  };
}
