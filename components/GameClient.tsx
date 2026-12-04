"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Game, type GameResult } from "@/lib/game";
import { toBn } from "@/lib/bn";

type Screen = "menu" | "play" | "paused" | "over";

const BEST_KEY = "ammu-best";
const MUTE_KEY = "ammu-muted";

export default function GameClient({ fontFamily }: { fontFamily: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const bestRef = useRef(0);
  const [screen, setScreen] = useState<Screen>("menu");
  const [result, setResult] = useState<GameResult | null>(null);
  const [best, setBest] = useState(0);
  const [newBest, setNewBest] = useState(false);
  const [challenge, setChallenge] = useState<number | null>(null);
  const [muted, setMuted] = useState(false);
  const [toast, setToast] = useState("");

  // boot the game engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const storedBest = Number(localStorage.getItem(BEST_KEY) || 0);
    bestRef.current = Number.isFinite(storedBest) ? storedBest : 0;
    setBest(bestRef.current);
    const storedMute = localStorage.getItem(MUTE_KEY) === "1";
    setMuted(storedMute);

    const c = Number(new URLSearchParams(window.location.search).get("c"));
    if (Number.isInteger(c) && c > 0 && c < 1_000_000) setChallenge(c);

    const game = new Game(canvas, fontFamily, {
      onGameOver: (r) => {
        const isBest = r.score > bestRef.current;
        if (isBest) {
          bestRef.current = r.score;
          localStorage.setItem(BEST_KEY, String(r.score));
          setBest(r.score);
        }
        setNewBest(isBest);
        setResult(r);
        setScreen("over");
      },
    });
    game.setMuted(storedMute);
    gameRef.current = game;

    // make sure the Bangla font is ready before canvas text is drawn
    document.fonts?.load(`700 20px ${fontFamily}`).catch(() => {});

    return () => {
      game.destroy();
      gameRef.current = null;
    };
  }, [fontFamily]);

  const start = useCallback(() => {
    gameRef.current?.start();
    setResult(null);
    setScreen("play");
  }, []);

  const pause = useCallback(() => {
    gameRef.current?.pause();
    setScreen((s) => (s === "play" ? "paused" : s));
  }, []);

  const resume = useCallback(() => {
    gameRef.current?.resume();
    setScreen((s) => (s === "paused" ? "play" : s));
  }, []);

  // keyboard shortcuts + auto-pause when the tab is hidden
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "Enter") {
        if (screen === "menu" || screen === "over") {
          e.preventDefault();
          start();
        } else if (screen === "paused") {
          e.preventDefault();
          resume();
        }
      } else if (e.key === "Escape" || e.key.toLowerCase() === "p") {
        if (screen === "play") pause();
        else if (screen === "paused") resume();
      }
    };
    const onVis = () => {
      if (document.hidden && screen === "play") pause();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [screen, start, pause, resume]);

  const toggleMute = () => {
    const m = !muted;
    setMuted(m);
    gameRef.current?.setMuted(m);
    localStorage.setItem(MUTE_KEY, m ? "1" : "0");
  };

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(""), 2200);
  };

  const shareInfo = () => {
    const score = result?.score ?? best;
    const url = `${window.location.origin}/?c=${score}`;
    const text = result
      ? `আম্মুর উড়ন্ত স্যান্ডেল থেকে ${toBn(result.time)} সেকেন্ড পালিয়ে বেঁচেছি, স্কোর ${toBn(result.score)}! 🩴 তুমি আমাকে হারাতে পারবে?`
      : `আম্মুর হাত থেকে পালাও! 🩴 উড়ে আসা স্যান্ডেল থেকে কতক্ষণ বাঁচতে পারো দেখি!`;
    return { url, text };
  };

  const copyText = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      showToast("লিংক কপি হয়েছে! বন্ধুদের পাঠাও 🔗");
    } catch {
      window.prompt("এই লিংকটা কপি করো:", value);
    }
  };

  const share = async () => {
    const { url, text } = shareInfo();
    if (navigator.share) {
      try {
        await navigator.share({ title: "আম্মুর হাত থেকে পালাও 🩴", text, url });
        return;
      } catch (err) {
        if ((err as DOMException)?.name === "AbortError") return;
      }
    }
    await copyText(`${text} ${url}`);
  };

  const shareWhatsApp = () => {
    const { url, text } = shareInfo();
    window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, "_blank", "noopener");
  };

  const shareFacebook = () => {
    const { url } = shareInfo();
    window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`, "_blank", "noopener");
  };

  return (
    <main className="stage">
      <canvas ref={canvasRef} className="game-canvas" aria-label="গেম স্ক্রিন" />

      {(screen === "play" || screen === "paused") && (
        <div className="top-controls">
          <button className="icon-btn" onClick={screen === "play" ? pause : resume} aria-label="থামাও">
            {screen === "play" ? "⏸" : "▶"}
          </button>
          <button className="icon-btn" onClick={toggleMute} aria-label="সাউন্ড">
            {muted ? "🔇" : "🔊"}
          </button>
        </div>
      )}

      {screen === "menu" && (
        <div className="overlay">
          <div className="panel">
            <div className="big-emoji">🩴</div>
            <h1>আম্মুর হাত থেকে পালাও</h1>
            <p className="story">
              তুমি মোবাইল টিপছিলে, আম্মু দেখে ফেলেছে! উড়ে আসা স্যান্ডেল থেকে বাঁচো। যত বেশি সময় টিকবে, স্যান্ডেল তত
              দ্রুত আসবে।
            </p>
            {challenge !== null && (
              <div className="challenge">
                🔥 তোমার বন্ধুর স্কোর <b>{toBn(challenge)}</b> — হারাতে পারবে?
              </div>
            )}
            <ul className="howto">
              <li>
                👆 <b>মোবাইলে:</b> স্ক্রিনে আঙুল টেনে নড়াও
              </li>
              <li>
                ⌨️ <b>কম্পিউটারে:</b> অ্যারো কী / WASD বা মাউস
              </li>
              <li>
                📖 <b>&quot;পড়তে বস!&quot;</b> ধরলে আম্মু ৫ সেকেন্ড খুশি, স্যান্ডেল বন্ধ, +৫০
              </li>
              <li>❤️ তিনবার স্যান্ডেল খেলেই খেলা শেষ!</li>
            </ul>
            <button className="btn primary" onClick={start}>
              খেলা শুরু করো ▶
            </button>
            {best > 0 && <p className="best">তোমার সেরা স্কোর: {toBn(best)}</p>}
            <div className="row">
              <button className="btn small" onClick={share}>
                📤 বন্ধুদের পাঠাও
              </button>
              <button className="btn small ghost" onClick={toggleMute}>
                {muted ? "🔇 সাউন্ড বন্ধ" : "🔊 সাউন্ড চালু"}
              </button>
            </div>
          </div>
        </div>
      )}

      {screen === "paused" && (
        <div className="overlay">
          <div className="panel">
            <h2>⏸ থামানো আছে</h2>
            <p className="story">আম্মু একটু অপেক্ষা করছে... বেশিক্ষণ না কিন্তু!</p>
            <button className="btn primary" onClick={resume}>
              আবার চালাও ▶
            </button>
          </div>
        </div>
      )}

      {screen === "over" && result && (
        <div className="overlay">
          <div className="panel">
            <div className="big-emoji">😵</div>
            <h2>ধরা খেয়ে গেলে!</h2>
            <p className="story">আম্মুর স্যান্ডেল থেকে আর বাঁচা গেলো না।</p>
            <div className="stats">
              <div>
                <span className="stat-num">{toBn(result.score)}</span>
                <span className="stat-label">স্কোর</span>
              </div>
              <div>
                <span className="stat-num">{toBn(result.time)}</span>
                <span className="stat-label">সেকেন্ড টিকেছো</span>
              </div>
              <div>
                <span className="stat-num">{toBn(result.books)}</span>
                <span className="stat-label">বার পড়তে বসেছো</span>
              </div>
            </div>
            {newBest ? (
              <p className="best new">🏆 নতুন রেকর্ড!</p>
            ) : (
              <p className="best">সেরা স্কোর: {toBn(best)}</p>
            )}
            {challenge !== null && (
              <p className="best">
                {result.score > challenge
                  ? `🎉 বন্ধুর ${toBn(challenge)} স্কোর হারিয়ে দিয়েছো!`
                  : `বন্ধুর স্কোর ${toBn(challenge)} — আরেকবার চেষ্টা করো!`}
              </p>
            )}
            <button className="btn primary" onClick={start}>
              আবার খেলো 🔁
            </button>
            <p className="share-title">স্কোর শেয়ার করে বন্ধুদের চ্যালেঞ্জ দাও:</p>
            <div className="row">
              <button className="btn small wa" onClick={shareWhatsApp}>
                WhatsApp
              </button>
              <button className="btn small fb" onClick={shareFacebook}>
                Facebook
              </button>
              <button className="btn small" onClick={share}>
                📤 শেয়ার / কপি
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}
