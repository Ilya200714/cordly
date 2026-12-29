"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type Phase = "checking" | "done" | "error";

export default function ConfirmEmailPage() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("checking");

  useEffect(() => {
    let finished = false;
    const finish = (ok: boolean) => {
      if (finished) return;
      finished = true;
      setPhase(ok ? "done" : "error");
    };

    // PKCE-флоу: обмен кода на сессию (если клиент сам не успел)
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    if (code) {
      supabase.auth
        .exchangeCodeForSession(code)
        .then(() => supabase.auth.getSession())
        .then(({ data }) => finish(!!data.session))
        .catch(() => finish(false));
    }

    supabase.auth.getSession().then(({ data }) => {
      if (data.session) finish(true);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (session) finish(true);
    });

    const timer = setTimeout(() => finish(false), 12000);
    return () => {
      sub.subscription.unsubscribe();
      clearTimeout(timer);
    };
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0f1014] via-[#151722] to-[#0f1014] px-4">
      <div className="w-full max-w-md bg-[#181920]/90 backdrop-blur-xl rounded-3xl p-8 shadow-2xl border border-white/10 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/logo.png"
          alt="Cordly"
          className="w-44 mx-auto mb-2 select-none"
          draggable={false}
        />

        {phase === "checking" && (
          <>
            <div className="w-10 h-10 mx-auto mb-4 rounded-full border-4 border-indigo-500/30 border-t-indigo-400 animate-spin" />
            <h1 className="text-xl font-bold text-white mb-2">
              Подтверждаем твою почту…
            </h1>
            <p className="text-sm text-zinc-400">
              Секунду, завершаем регистрацию.
            </p>
          </>
        )}

        {phase === "done" && (
          <>
            <div className="text-5xl mb-4">🎉</div>
            <h1 className="text-2xl font-bold text-white mb-2">
              Почта подтверждена!
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed mb-6">
              Спасибо! Твой аккаунт Cordly активирован — теперь можно
              общаться, создавать серверы и звонить друзьям.
            </p>
            <button
              onClick={() => router.push("/")}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 text-white font-semibold text-sm shadow-lg shadow-indigo-500/25 transition active:scale-[0.98]"
            >
              Перейти в Cordly
            </button>
          </>
        )}

        {phase === "error" && (
          <>
            <div className="text-5xl mb-4">📭</div>
            <h1 className="text-xl font-bold text-white mb-2">
              Не удалось подтвердить почту
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed mb-2">
              Ссылка могла устареть или уже была использована.
            </p>
            <p className="text-xs text-zinc-500 leading-relaxed mb-6">
              Если ты уже подтверждал почту ранее — просто войди со своим
              email и паролем на главной странице. Иначе зарегистрируйся
              заново, чтобы получить свежее письмо.
            </p>
            <button
              onClick={() => router.push("/")}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 text-white font-semibold text-sm shadow-lg shadow-indigo-500/25 transition active:scale-[0.98]"
            >
              На главную
            </button>
          </>
        )}
      </div>
    </div>
  );
}
