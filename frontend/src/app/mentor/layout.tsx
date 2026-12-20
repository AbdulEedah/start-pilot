"use client"

import { useEffect } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { GraduationCap, LayoutDashboard, LogOut, MessageSquare, Rocket, UserCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/theme-toggle"
import { useAuth } from "@/components/auth-provider"
import { useUnreadMessages } from "@/lib/use-unread-messages"

const NAV = [
  { href: "/mentor", label: "Overview", icon: LayoutDashboard },
  { href: "/mentor/messages", label: "Messages", icon: MessageSquare },
  { href: "/mentor/profile", label: "My Profile", icon: UserCircle },
]

export default function MentorLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const { user, isAuthenticated, isLoading, logout } = useAuth()

  const isMentor = user?.role === "mentor"
  const unread = useUnreadMessages(isAuthenticated && isMentor)

  // Mentor portal is for mentor accounts only.
  useEffect(() => {
    if (isLoading) return
    if (!isAuthenticated) {
      router.replace("/login")
    } else if (!isMentor) {
      router.replace(user?.is_staff ? "/admin" : "/dashboard")
    }
  }, [isLoading, isAuthenticated, isMentor, user?.is_staff, router])

  const handleLogout = async () => {
    await logout()
    router.push("/")
  }

  if (isLoading || !isAuthenticated || !isMentor) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 bg-primary/10 rounded-2xl flex items-center justify-center animate-pulse">
            <GraduationCap className="w-6 h-6 text-primary" />
          </div>
          <p className="text-sm font-medium text-muted-foreground animate-pulse">Loading mentor portal...</p>
        </div>
      </div>
    )
  }

  const isActive = (href: string) => (href === "/mentor" ? pathname === href : pathname.startsWith(href))

  return (
    <div className="flex flex-col md:flex-row h-screen bg-background overflow-hidden">
      {/* Mobile header + tabs */}
      <header className="md:hidden border-b bg-card/80 backdrop-blur-md shrink-0">
        <div className="h-14 px-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center shadow-md">
              <Rocket className="w-5 h-5 text-primary-foreground" />
            </div>
            <span className="font-bold font-heading">Mentor Portal</span>
          </div>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <Button variant="ghost" size="icon" onClick={handleLogout} aria-label="Sign out">
              <LogOut className="w-4 h-4" />
            </Button>
          </div>
        </div>
        <nav className="flex px-2 pb-2 gap-1 overflow-x-auto">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium whitespace-nowrap ${
                isActive(item.href) ? "bg-primary/10 text-primary font-bold" : "text-muted-foreground"
              }`}
            >
              <item.icon className="w-4 h-4" />
              {item.label}
              {item.href === "/mentor/messages" && unread > 0 && (
                <span className="min-w-5 h-5 px-1.5 rounded-full bg-primary text-primary-foreground text-[11px] font-bold flex items-center justify-center">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
          ))}
        </nav>
      </header>

      {/* Desktop sidebar */}
      <aside className="w-64 border-r bg-card/30 backdrop-blur-md hidden md:flex flex-col shrink-0">
        <div className="p-6 flex items-center gap-2">
          <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center shadow-md">
            <Rocket className="w-5 h-5 text-primary-foreground" />
          </div>
          <div className="leading-tight">
            <span className="font-bold font-heading text-lg block">Start Pilot</span>
            <span className="text-[10px] font-bold uppercase tracking-widest text-primary">Mentor Portal</span>
          </div>
        </div>

        <nav className="flex-1 px-4 space-y-1">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item.href) ? "page" : undefined}
              className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                isActive(item.href)
                  ? "bg-primary/10 text-primary border border-primary/20 font-bold"
                  : "hover:bg-accent text-muted-foreground hover:text-foreground"
              }`}
            >
              <item.icon className="w-4 h-4" />
              <span>{item.label}</span>
              {item.href === "/mentor/messages" && unread > 0 && (
                <span className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-primary text-primary-foreground text-[11px] font-bold flex items-center justify-center">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
          ))}
        </nav>

        <div className="p-4 border-t space-y-4">
          <div className="flex items-center justify-between px-2">
            <ThemeToggle />
            <Button
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              className="text-muted-foreground hover:text-destructive"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </Button>
          </div>
          <div className="px-2">
            <p className="text-xs font-medium text-foreground">{user?.full_name}</p>
            <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">{children}</main>
    </div>
  )
}
