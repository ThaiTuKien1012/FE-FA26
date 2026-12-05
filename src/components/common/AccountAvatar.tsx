import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { authService } from '../../services/authService';

const AvatarContext = createContext<{
  src: string | null;
  avatarUpdated: (path: string | null) => void;
}>({ src: null, avatarUpdated: () => {} });

export function AccountAvatarProvider({ avatarUrl, children }: { avatarUrl?: string | null; children: ReactNode }) {
  // Each successful upload invalidates the previous image even when the API path stays the same.
  const [uploaded, setUploaded] = useState<{ path: string | null }>();
  const source = uploaded ? uploaded.path : avatarUrl;
  const [image, setImage] = useState<{ source: string; upload: typeof uploaded; url: string }>();

  useEffect(() => {
    setImage(undefined);
    if (!source || !/^\/api\/users\/\d+\/avatar$/.test(source)) return;
    const controller = new AbortController();
    const sessionId = authService.getSessionId();
    let url: string | undefined;

    void (async () => {
      const response = await authService.request(source, { signal: controller.signal });
      if (!response.ok) return;
      const blob = await response.blob();
      if (controller.signal.aborted || authService.getSessionId() !== sessionId) return;
      url = URL.createObjectURL(blob);
      const preview = new Image();
      preview.src = url;
      await preview.decode();
      if (!controller.signal.aborted && authService.getSessionId() === sessionId) {
        setImage({ source, upload: uploaded, url });
      }
    })().catch(() => {
      if (url) URL.revokeObjectURL(url);
      url = undefined;
    });

    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
      url = undefined;
    };
  }, [source, uploaded]);

  const src = image && image.source === source && image.upload === uploaded ? image.url : null;
  return <AvatarContext.Provider value={{ src, avatarUpdated: path => setUploaded({ path }) }}>{children}</AvatarContext.Provider>;
}

export const useAvatarUpdate = () => useContext(AvatarContext).avatarUpdated;

export function AccountAvatar({ initials, className }: { initials: string; className: string }) {
  const { src } = useContext(AvatarContext);
  const [failed, setFailed] = useState<string>();
  return src && failed !== src
    ? <img src={src} alt="" className={className} onError={() => setFailed(src)} />
    : <span aria-hidden="true">{initials}</span>;
}
