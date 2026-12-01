import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { Lock, Eye, EyeOff } from 'lucide-react';

interface PasswordGuardProps {
  onUnlock: () => void;
}

export default function PasswordGuard({ onUnlock }: PasswordGuardProps) {
  const [inputPassword, setInputPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [requiresPassword, setRequiresPassword] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  const toTime = (value?: string | null): number => {
    if (!value) return 0;
    const time = Date.parse(value);
    return Number.isNaN(time) ? 0 : time;
  };

  useEffect(() => {
    checkPasswordRequirement();
  }, []);

  const checkPasswordRequirement = async () => {
    setError('');
    setIsLoading(true);
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      const res = await fetch('/api/entry-password/required', {
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!res.ok) {
        console.error("Failed to fetch password requirement:", res.status);
        setError("서버 연결에 실패했습니다. 새로고침 해주세요.");
        setIsLoading(false);
        return;
      }

      const data = await res.json();
      const requiresAuth = !!data.required;
      const passwordUpdatedAt = typeof data.passwordUpdatedAt === 'string' ? data.passwordUpdatedAt : null;
      setRequiresPassword(requiresAuth);

      // If no password required, unlock immediately
      if (!requiresAuth) {
        localStorage.removeItem('entrancePasswordVerified');
        localStorage.removeItem('entrancePasswordVersion');
        localStorage.removeItem('verifiedAt');
        onUnlock();
        setIsLoading(false);
        return;
      }

      // If already verified and password was not changed after verification, keep unlocked.
      const isVerified = localStorage.getItem('entrancePasswordVerified') === 'true';
      const verifiedAt = localStorage.getItem('verifiedAt');
      const verifiedAtTime = toTime(verifiedAt);
      const updatedAtTime = toTime(passwordUpdatedAt);

      if (isVerified && verifiedAtTime > 0 && verifiedAtTime >= updatedAtTime) {
        if (passwordUpdatedAt) {
          localStorage.setItem('entrancePasswordVersion', passwordUpdatedAt);
        }
        onUnlock();
        setIsLoading(false);
        return;
      }

      localStorage.removeItem('entrancePasswordVerified');
      localStorage.removeItem('entrancePasswordVersion');
      localStorage.removeItem('verifiedAt');

      // Require password entry
      setIsLoading(false);
    } catch (err) {
      console.error("Failed to fetch password requirement", err);
      // fail-closed: never auto-unlock on error
      setError("서버 연결에 실패했습니다. 새로고침 해주세요.");
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!inputPassword) {
      setError("비밀번호를 입력하세요.");
      return;
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      const res = await fetch('/api/entry-password/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: inputPassword }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();

      if (data.valid) {
        const passwordUpdatedAt = typeof data.passwordUpdatedAt === 'string' ? data.passwordUpdatedAt : null;
        // Store in localStorage so user doesn't need to re-enter in same browser
        localStorage.setItem('entrancePasswordVerified', 'true');
        localStorage.setItem('verifiedAt', new Date().toISOString());
        if (passwordUpdatedAt) {
          localStorage.setItem('entrancePasswordVersion', passwordUpdatedAt);
        } else {
          localStorage.removeItem('entrancePasswordVersion');
        }
        onUnlock();
      } else {
        setError("암호가 일치하지 않습니다.");
        setInputPassword("");
      }
    } catch (err) {
      console.error("Password verification failed", err);
      if (err instanceof Error && err.name === 'AbortError') {
        setError("요청 시간 초과. 다시 시도해주세요.");
      } else {
        setError("네트워크 오류가 발생했습니다.");
      }
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 to-slate-800 flex items-center justify-center">
        <div className="text-white">로딩 중...</div>
      </div>
    );
  }

  if (!requiresPassword) {
    if (!error) return null;
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 to-slate-800 flex items-center justify-center p-4">
        <div className="text-center text-white">
          <p role="alert">학교 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.</p>
          <button onClick={checkPasswordRequirement} className="mt-4 rounded-lg bg-blue-600 px-4 py-2 font-bold">다시 연결</button>
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen bg-gradient-to-br from-slate-900 to-slate-800 flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ delay: 0.2 }}
        className="w-full max-w-md"
      >
        <div className="bg-white rounded-2xl shadow-2xl p-8">
          {/* Logo and Title */}
          <div className="text-center mb-8">
            <motion.div
              animate={{ y: [0, -10, 0] }}
              transition={{ duration: 2, repeat: Infinity }}
              className="inline-block mb-4"
            >
              <div className="bg-gradient-to-br from-blue-600 to-blue-700 rounded-full p-4">
                <Lock className="text-white" size={32} />
              </div>
            </motion.div>
            <h1 className="text-2xl font-bold text-gray-800">OGEUM NEST</h1>
            <p className="text-gray-600 text-sm mt-2">비밀번호를 입력하세요</p>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={inputPassword}
                onChange={(e) => setInputPassword(e.target.value)}
                placeholder="비밀번호 입력"
                className="w-full px-4 py-3 border-2 border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition"
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-500 hover:text-gray-700"
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>

            {error && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-red-100 border border-red-400 text-red-700 px-4 py-2 rounded text-sm"
              >
                {error}
              </motion.div>
            )}

            <button
              type="submit"
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 rounded-lg transition transform hover:scale-105 active:scale-95"
            >
              입장
            </button>
          </form>

          {/* Footer */}
          <p className="text-center text-gray-500 text-xs mt-6">
            본 사이트는 암호로 보호되고 있습니다.
          </p>
        </div>
      </motion.div>
    </motion.div>
  );
}
