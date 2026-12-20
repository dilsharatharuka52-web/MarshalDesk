"use client";

const SDK_SRC = "https://connect.facebook.net/en_US/sdk.js";
const SDK_ID = "facebook-jssdk";
const SDK_TIMEOUT_MS = 15_000;
const SIGNUP_TIMEOUT_MS = 5 * 60 * 1000;

type FacebookLoginResponse = {
  status?: string;
  authResponse?: { code?: string } | null;
};

type FacebookLoginOptions = {
  config_id: string;
  response_type: "code";
  override_default_response_type: boolean;
  extras: {
    setup: Record<string, unknown>;
    featureType: string;
    sessionInfoVersion: "3";
  };
};

type FacebookSdk = {
  init(options: {
    appId: string;
    autoLogAppEvents?: boolean;
    xfbml?: boolean;
    version: string;
  }): void;
  login(
    callback: (response: FacebookLoginResponse) => void,
    options: FacebookLoginOptions,
  ): void;
};

declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

export type EmbeddedSignupResult = {
  code: string;
  phoneNumberId: string;
  wabaId: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFacebookOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname;
    return host === "facebook.com" || host.endsWith(".facebook.com");
  } catch {
    return false;
  }
}

let sdkPromise: Promise<FacebookSdk> | null = null;

/**
 * Loads and initializes Meta's JS SDK once. Loading it before the owner clicks
 * keeps the popup inside the click's user gesture, so browsers don't block it.
 */
export function loadEmbeddedSignupSdk(
  appId: string,
  version: string,
): Promise<FacebookSdk> {
  if (typeof window === "undefined") {
    return Promise.reject(
      new Error("Meta Embedded Signup runs in the browser"),
    );
  }
  if (window.FB) {
    window.FB.init({ appId, xfbml: true, version });
    return Promise.resolve(window.FB);
  }
  if (sdkPromise) return sdkPromise;

  sdkPromise = new Promise<FacebookSdk>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      const fb = window.FB;
      if (!fb) {
        reject(new Error("Couldn't load Meta's sign-in SDK."));
        return;
      }
      settled = true;
      fb.init({ appId, xfbml: true, version });
      resolve(fb);
    };
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("Meta's sign-in SDK took too long to load."));
    }, SDK_TIMEOUT_MS);

    window.fbAsyncInit = () => {
      window.clearTimeout(timeout);
      finish();
    };

    const existing = document.getElementById(SDK_ID);
    if (existing) {
      const poll = window.setInterval(() => {
        if (!window.FB) return;
        window.clearInterval(poll);
        window.clearTimeout(timeout);
        finish();
      }, 100);
      return;
    }

    const script = document.createElement("script");
    script.id = SDK_ID;
    script.async = true;
    script.defer = true;
    script.crossOrigin = "anonymous";
    script.src = SDK_SRC;
    script.onerror = () => {
      window.clearTimeout(timeout);
      if (settled) return;
      settled = true;
      reject(new Error("Couldn't load Meta's sign-in SDK."));
    };
    document.body.appendChild(script);
  });

  return sdkPromise;
}

function readSessionInfo(payload: Record<string, unknown>): {
  phoneNumberId: string;
  wabaId: string;
} | null {
  const root = payload.data;
  const data = isRecord(root) && isRecord(root.data) ? root.data : root;
  if (!isRecord(data)) return null;
  const phoneNumberId = data.phone_number_id;
  const wabaId = data.waba_id;
  if (typeof phoneNumberId !== "string" || typeof wabaId !== "string") {
    return null;
  }
  if (!phoneNumberId || !wabaId) return null;
  return { phoneNumberId, wabaId };
}

/**
 * Opens Meta Embedded Signup and waits for both halves of the result: the
 * OAuth code from `FB.login` and the chosen WABA/phone from the
 * `WA_EMBEDDED_SIGNUP` FINISH message. Either arriving first is fine.
 */
export function startEmbeddedSignup(
  fb: FacebookSdk,
  configId: string,
): Promise<EmbeddedSignupResult> {
  return new Promise<EmbeddedSignupResult>((resolve, reject) => {
    let code: string | null = null;
    let session: { phoneNumberId: string; wabaId: string } | null = null;
    let settled = false;

    const cleanup = () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timeout);
    };
    const succeed = () => {
      if (settled || !code || !session) return;
      settled = true;
      cleanup();
      resolve({ code, ...session });
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    function onMessage(event: MessageEvent) {
      if (!isFacebookOrigin(event.origin)) return;
      if (typeof event.data !== "string") return;
      let payload: unknown;
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!isRecord(payload) || payload.type !== "WA_EMBEDDED_SIGNUP") return;
      if (payload.event === "CANCEL") {
        fail("WhatsApp signup was cancelled.");
        return;
      }
      if (payload.event !== "FINISH") return;
      const info = readSessionInfo(payload);
      if (info) {
        session = info;
        succeed();
      }
    }

    const timeout = window.setTimeout(
      () => fail("WhatsApp signup timed out. Try again."),
      SIGNUP_TIMEOUT_MS,
    );
    window.addEventListener("message", onMessage);

    fb.login(
      (response) => {
        const authCode = response.authResponse?.code;
        if (!authCode) {
          fail("WhatsApp signup was cancelled.");
          return;
        }
        code = authCode;
        succeed();
      },
      {
        config_id: configId,
        response_type: "code",
        override_default_response_type: true,
        extras: {
          setup: {},
          featureType: "",
          sessionInfoVersion: "3",
        },
      },
    );
  });
}
