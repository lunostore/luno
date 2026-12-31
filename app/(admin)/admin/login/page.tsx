"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion } from "framer-motion";
import { Eye, EyeOff } from "lucide-react";
import { signInAdmin } from "@/lib/firebase/auth";
import { useAuth } from "@/features/auth/AuthProvider";
import { toast } from "sonner";

const loginSchema = z.object({
  email: z.string().email("برجاء إدخال بريد إلكتروني صحيح"),
  password: z.string().min(6, "كلمة المرور يجب أن لا تقل عن 6 أحرف"),
});

type LoginForm = z.infer<typeof loginSchema>;

export default function AdminLoginPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  // If already signed in via Firebase Auth, sync HTTP-only admin session cookie automatically
  useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    (async () => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch("/api/admin/auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
        });
        if (!cancelled && res.ok) {
          router.replace("/admin");
        }
      } catch {
        // Stay on login page if session sync fails
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, authLoading, router]);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({ resolver: zodResolver(loginSchema) });

  const onSubmit = async (data: LoginForm) => {
    setLoading(true);
    try {
      const signedInUser = await signInAdmin(data.email, data.password);
      const idToken = await signedInUser.getIdToken();
      const sessionRes = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });
      if (!sessionRes.ok) {
        throw new Error("تعذر إنشاء جلسة الإدارة الآمنة. يرجى المحاولة مرة أخرى.");
      }
      toast.success("أهلاً بك! تم تسجيل الدخول بنجاح.");
      router.push("/admin");
    } catch (err: unknown) {
      console.error("Admin Login Error:", err);

      const firebaseErr = err as { code?: string; message?: string };
      let message = "بيانات الدخول غير صحيحة";
      if (firebaseErr?.code === "auth/unauthorized-domain") {
        message = "الدومين غير مصرح له في Firebase Console (Authorized Domains).";
      } else if (firebaseErr?.code === "auth/invalid-credential" || firebaseErr?.code === "auth/user-not-found" || firebaseErr?.code === "auth/wrong-password") {
        message = "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
      } else if (err instanceof Error && err.message) {
        message = err.message;
      }
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-black flex items-center justify-center px-4" dir="rtl">
      <motion.div
        className="w-full max-w-md"
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        {/* Logo */}
        <div className="text-center mb-10">
          <span className="text-5xl font-black text-white tracking-tighter">LUNO STORE</span>
          <p className="text-gray-400 text-sm mt-2">لوحة التحكم والإدارة</p>
        </div>

        {/* Card */}
        <div className="bg-white rounded-2xl p-8 shadow-2xl space-y-6">
          <h1 className="text-2xl font-bold text-zinc-900">تسجيل الدخول</h1>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                البريد الإلكتروني
              </label>
              <input
                type="email"
                placeholder="lunoegypt@gmail.com"
                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-black bg-white"
                {...register("email")}
              />
              {errors.email && (
                <p className="text-red-500 text-xs mt-1">{errors.email.message}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                كلمة المرور
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-black bg-white pl-10 pr-4"
                  {...register("password")}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-black"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {errors.password && (
                <p className="text-red-500 text-xs mt-1">{errors.password.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 bg-black text-white rounded-xl font-semibold text-sm hover:bg-gray-900 transition-colors disabled:opacity-50 flex items-center justify-center gap-2 mt-2"
            >
              {loading ? (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                "تسجيل الدخول"
              )}
            </button>
          </form>
        </div>
      </motion.div>
    </div>
  );
}
