import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "../hooks/useTranslation";
import { stageSharedSearchDraft } from "./sharedSearchDraft";

function receiveTitle(token: string) {
  const worker = navigator.serviceWorker?.controller;
  if (!worker || !/^[a-f0-9-]{36}$/.test(token)) return Promise.resolve(null);
  return new Promise<unknown>((resolve) => {
    const channel = new MessageChannel();
    const finish = (value: unknown) => {
      clearTimeout(timeout);
      channel.port1.close();
      resolve(value);
    };
    const timeout = setTimeout(() => finish(null), 2500);
    channel.port1.onmessage = (event) => finish(event.data);
    try { worker.postMessage({ type: "take-shared-title", token }, [channel.port2]); }
    catch { finish(null); }
  });
}

export default function SharedTitlePage() {
  const { t } = useTranslation();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const pending = useRef<{ token: string; title: Promise<unknown> }>();

  useEffect(() => {
    const token = hash.slice(1);
    if (!pending.current || pending.current.token !== token) pending.current = { token, title: receiveTitle(token) };
    let active = true;
    void pending.current.title.then((title) => {
      if (!active) return;
      stageSharedSearchDraft(title);
      navigate("/browse/search", { replace: true });
    });
    return () => { active = false; };
  }, [hash, navigate]);

  return <p className="yomi-workspace" role="status">{t("opening_shared_title")}</p>;
}
