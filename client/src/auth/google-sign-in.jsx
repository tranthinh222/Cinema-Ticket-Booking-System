import { useEffect, useRef, useState } from "react";

let scriptPromise;
let initializedClientId;
let currentHandler;

function loadGoogleScript() {
  if (globalThis.google?.accounts?.id) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      scriptPromise = null;
      reject(new Error("Google Identity Services did not load"));
    };
    document.head.append(script);
  });
  return scriptPromise;
}

export function GoogleSignIn({ clientId, onCredential }) {
  const button = useRef(null);
  const handler = useRef(onCredential);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    handler.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    if (!clientId) return undefined;
    let active = true;
    currentHandler = (credential) => {
      if (active) handler.current(credential);
    };

    loadGoogleScript().then(() => {
      if (!active || !button.current) return;
      if (initializedClientId !== clientId) {
        globalThis.google.accounts.id.initialize({
          client_id: clientId,
          ux_mode: "popup",
          auto_select: false,
          callback: ({ credential }) => currentHandler?.(credential),
        });
        initializedClientId = clientId;
      }
      button.current.replaceChildren();
      globalThis.google.accounts.id.renderButton(button.current, {
        theme: "outline", size: "large", text: "signin_with", locale: "vi",
        width: Math.min(400, Math.floor(button.current.clientWidth)),
      });
    }).catch(() => {
      if (active) setLoadError(true);
    });

    return () => {
      active = false;
      currentHandler = null;
    };
  }, [clientId]);

  if (!clientId) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-center text-sm text-muted-foreground">Hoặc</p>
      <div ref={button} className="w-full overflow-hidden rounded-lg" />
      {loadError && <p role="alert" className="text-sm text-destructive">Không tải được đăng nhập Google. Vui lòng tải lại trang hoặc dùng email và mật khẩu.</p>}
    </div>
  );
}
