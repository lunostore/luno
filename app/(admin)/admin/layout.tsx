"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Users,
  Tag,
  Settings,
  MessageSquare,
  LogOut,
  ChevronRight,
  ShieldCheck,
  AlertTriangle,
  Truck,
  Menu,
  X,
  Activity,
  Bot,
  ChevronDown,
  ChevronUp,
  Ruler,
  Sparkles,
  Info,
  Shield,
  Type,
  CreditCard,
  Share2,
  ShieldAlert,
  Star,
  Gift,
  Megaphone,
} from "lucide-react";
import { signOut } from "@/lib/firebase/auth";
import { toast } from "sonner";
import { useAuth } from "@/features/auth/AuthProvider";
import { Spinner } from "@/components/ui/Spinner";
import { AdminNotificationCenter } from "@/components/admin/AdminNotificationCenter";

const navItems = [
  { href: "/admin", label: "لوحة التحكم", icon: LayoutDashboard },
  { href: "/admin/campaigns", label: "الحملات الإعلانية", icon: Megaphone },
  { href: "/admin/analytics", label: "التحليلات والزوار", icon: Activity },
  { href: "/admin/analytics/chat", label: "تحليلات الشات بوت", icon: Bot },
  { href: "/admin/reviews", label: "تقييمات العملاء", icon: Star },
  { href: "/admin/products", label: "المنتجات", icon: Package },
  { href: "/admin/orders", label: "الطلبات", icon: ShoppingCart },
  { href: "/admin/shipping", label: "أسعار الشحن", icon: Truck },
  { href: "/admin/messages", label: "الرسائل والشكاوى", icon: MessageSquare },
  { href: "/admin/errors", label: "أخطاء النظام", icon: AlertTriangle },
  { href: "/admin/customers", label: "العملاء", icon: Users },
  { href: "/admin/categories", label: "الفئات", icon: Tag },
  { href: "/admin/settings", label: "الإعدادات", icon: Settings },
];

const SETTINGS_SUBITEMS = [
  { tab: "maintenance", label: "الصيانة والتايمر", icon: ShieldAlert },
  { tab: "offers", label: "العروض والإعلانات", icon: Gift },
  { tab: "media", label: "وسائط الهيرو والإنترو", icon: Sparkles },
  { tab: "sizeCharts", label: "جداول المقاسات المخصصة", icon: Ruler },
  { tab: "about", label: "صفحة من نحن", icon: Info },
  { tab: "policies", label: "الشروط والسياسات", icon: Shield },
  { tab: "copy", label: "نصوص وعناوين المتجر", icon: Type },
  { tab: "payments", label: "بيانات الدفع والتواصل", icon: CreditCard },
  { tab: "social", label: "روابط التواصل الاجتماعي", icon: Share2 },
] as const;

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading } = useAuth();
  const isLoginPage = pathname === "/admin/login";
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [settingsSubmenuOpen, setSettingsSubmenuOpen] = useState(true);

  // Auto-expand settings submenu if currently inside /admin/settings
  useEffect(() => {
    if (pathname.startsWith("/admin/settings")) {
      setSettingsSubmenuOpen(true);
    }
  }, [pathname]);

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (loading) return; // Wait for Firebase Auth to fully initialize
    if (!isLoginPage && !user) {
      router.replace("/admin/login");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, loading, isLoginPage]);

  useEffect(() => {
    // Force Light Mode for the Admin Dashboard
    const html = document.documentElement;
    const isDark = html.classList.contains("dark");
    if (isDark) {
      html.classList.remove("dark");
    }

    return () => {
      // Restore user storefront theme when leaving admin panel
      const savedTheme = localStorage.getItem("luno-theme") || localStorage.getItem("nxt-theme");
      if (savedTheme === "dark") {
        html.classList.add("dark");
      }
    };
  }, []);

  const handleSignOut = async () => {
    try {
      await signOut();
      await fetch("/api/admin/auth", { method: "DELETE" });
      router.push("/admin/login");
    } catch {
      toast.error("فشل تسجيل الخروج");
    }
  };

  if (isLoginPage) {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center text-white">
        <div className="text-center space-y-4">
          <Spinner size="lg" className="border-white border-t-transparent" />
          <p className="text-xs text-zinc-400 font-bold tracking-[0.2em] uppercase">جارٍ تحميل لوحة الإدارة</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  const SidebarContent = (
    <aside className="w-64 bg-zinc-950 border-r border-zinc-900 flex flex-col h-full shadow-2xl text-white">
      {/* Logo */}
      <div className="px-6 py-6 border-b border-zinc-900 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2 group">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="Luno Store Logo" className="h-6 w-auto object-contain invert group-hover:scale-105 transition-transform" />
        </Link>

        <button
          onClick={() => setMobileSidebarOpen(false)}
          className="lg:hidden p-1 text-zinc-400 hover:text-white"
        >
          <X size={20} />
        </button>
      </div>

      {/* User Info Capsule */}
      <div className="px-4 py-4 border-b border-zinc-900 bg-zinc-900/40">
        <div className="flex items-center gap-3 px-2">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-500 to-amber-300 text-zinc-950 flex items-center justify-center text-xs font-black shadow-md">
            A
          </div>
          <div className="overflow-hidden">
            <p className="text-xs font-bold truncate text-zinc-100">حساب المدير</p>
            <p className="text-[10px] text-zinc-400 truncate font-mono">lunoegypt@gmail.com</p>
          </div>
        </div>
      </div>

      {/* Navigation Items */}
      <nav className="flex-1 px-3 py-6 space-y-1.5 overflow-y-auto">
        {navItems.map(({ href, label, icon: Icon }) => {
          const isSettings = href === "/admin/settings";
          const isActive =
            href === "/admin"
              ? pathname === "/admin"
              : pathname.startsWith(href);

          if (isSettings) {
            return (
              <div key={href} className="space-y-1">
                <div className="flex items-center justify-between">
                  <Link
                    href={href}
                    onClick={() => setSettingsSubmenuOpen(true)}
                    className={`flex-1 group flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all duration-300 relative ${
                      isActive
                        ? "bg-white text-zinc-950 shadow-lg shadow-white/10"
                        : "text-zinc-400 hover:bg-zinc-900 hover:text-white"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon
                        size={16}
                        className={`transition-transform duration-300 group-hover:scale-110 ${
                          isActive ? "text-zinc-950" : "text-zinc-400 group-hover:text-amber-400"
                        }`}
                      />
                      <span>{label}</span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSettingsSubmenuOpen((prev) => !prev);
                      }}
                      className="p-1 rounded-lg hover:bg-zinc-800/80 text-zinc-400 hover:text-white transition-colors"
                      title="فتح/إغلاق أفرع الإعدادات"
                    >
                      {settingsSubmenuOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>

                    {isActive && (
                      <motion.div
                        layoutId="activeIndicatorAdmin"
                        className="absolute right-3 w-1.5 h-1.5 rounded-full bg-zinc-950"
                        transition={{ type: "spring", stiffness: 380, damping: 28 }}
                      />
                    )}
                  </Link>
                </div>

                {/* Submenu Accordion Rectangle */}
                <AnimatePresence>
                  {settingsSubmenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden bg-zinc-900/80 rounded-2xl border border-zinc-800 p-2 space-y-1 shadow-inner mr-2"
                    >
                      {SETTINGS_SUBITEMS.map((sub) => {
                        const SubIcon = sub.icon;
                        const subHref = `/admin/settings?tab=${sub.tab}`;
                        return (
                          <Link
                            key={sub.tab}
                            href={subHref}
                            className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[11px] font-bold text-zinc-400 hover:bg-zinc-800 hover:text-white transition-all group"
                          >
                            <SubIcon size={13} className="text-zinc-500 group-hover:text-amber-400 transition-colors" />
                            <span className="truncate">{sub.label}</span>
                          </Link>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          }

          return (
            <Link
              key={href}
              href={href}
              className={`group flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all duration-300 relative ${
                isActive
                  ? "bg-white text-zinc-950 shadow-lg shadow-white/10"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-white"
              }`}
            >
              <Icon
                size={16}
                className={`transition-transform duration-300 group-hover:scale-110 ${
                  isActive ? "text-zinc-950" : "text-zinc-400 group-hover:text-amber-400"
                }`}
              />
              {label}
              {isActive && (
                <motion.div
                  layoutId="activeIndicatorAdmin"
                  className="absolute right-3 w-1.5 h-1.5 rounded-full bg-zinc-950"
                  transition={{ type: "spring", stiffness: 380, damping: 28 }}
                />
              )}
            </Link>
          );
        })}
      </nav>

      {/* Footer actions inside sidebar */}
      <div className="px-3 pb-6 border-t border-zinc-900 pt-4">
        <button
          onClick={handleSignOut}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold text-zinc-400 hover:bg-red-950/40 hover:text-red-400 transition-all duration-300"
        >
          <LogOut size={16} className="text-zinc-400 group-hover:text-red-400" />
          تسجيل الخروج
        </button>
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex text-zinc-950 font-sans selection:bg-zinc-900 selection:text-white">
      {/* Desktop Sidebar (Fixed) */}
      <div className="hidden lg:block fixed top-0 bottom-0 left-0 z-30 w-64">
        {SidebarContent}
      </div>

      {/* Mobile Sidebar (Drawer Overlay) */}
      <AnimatePresence>
        {mobileSidebarOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileSidebarOpen(false)}
              className="lg:hidden fixed inset-0 bg-black/60 backdrop-blur-sm z-40"
            />
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="lg:hidden fixed top-0 bottom-0 left-0 z-50 w-64"
            >
              {SidebarContent}
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 lg:ml-64 ml-0 min-h-screen flex flex-col w-full min-w-0">
        {/* Top Header Bar */}
        <header className="h-16 border-b border-zinc-200/80 bg-white/80 backdrop-blur-md sticky top-0 z-20 px-4 sm:px-8 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-800 transition-colors"
              aria-label="القائمة"
            >
              <Menu size={20} />
            </button>

            <div className="flex items-center gap-2 text-zinc-400 text-xs font-medium">
              <span className="font-bold text-zinc-400 uppercase tracking-wider text-[10px] hidden sm:inline">لوحة التحكم</span>
              <ChevronRight size={12} className="hidden sm:inline" />
              <span className="text-zinc-900 font-bold capitalize truncate max-w-[150px] sm:max-w-none">
                {pathname.split("/").filter(Boolean).slice(1).join(" / ") || "لوحة التحكم"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Real-time Notification Center Bell Icon */}
            <AdminNotificationCenter />

            <div className="flex items-center gap-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200/60 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider shadow-sm">
              <ShieldCheck size={12} />
              <span className="hidden sm:inline">لوحة إدارة آمنة</span>
              <span className="sm:hidden">آمن</span>
            </div>
          </div>
        </header>

        {/* Content Wrapper */}
        <main className="flex-1 p-4 sm:p-6 md:p-10 max-w-7xl w-full mx-auto overflow-x-hidden">
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          >
            {children}
          </motion.div>
        </main>
      </div>
    </div>
  );
}
