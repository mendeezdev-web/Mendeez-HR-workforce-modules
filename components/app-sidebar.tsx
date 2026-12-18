"use client";

import { NAV_CHILDREN, NAV_GROUPS, SPINNER } from "@/lib/constants";
import type { AppSidebarItem } from "@/lib/types";
import { useState } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Circle, LogOut, MessageSquare, UserRound } from "lucide-react";
import { logout } from "@/lib/actions/login";
import { NAV_ICONS } from "@/components/nav-icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
} from "@/components/ui/sidebar";

// Shows the menu icon, or a spinner while the link you clicked is loading.
// useLinkStatus must sit inside the Link, which is why these are separate components.
function NavIcon({ Icon }: { Icon: typeof Circle }) {
  const { pending } = useLinkStatus();
  return pending ? <span className={SPINNER} aria-label="Loading" role="status" /> : <Icon />;
}

function PendingDot() {
  const { pending } = useLinkStatus();
  return pending ? <span className={SPINNER} aria-label="Loading" role="status" /> : null;
}

function isCurrent(pathname: string, href: string) {
  const path = href.split("?")[0];
  if (path === "/") return pathname === "/";
  return pathname === path || pathname.startsWith(path + "/");
}

// A shop-locked user gets /outlets?shop=... — carry that on to every sub-page too.
function carryQuery(href: string, child: string) {
  const query = href.split("?")[1];
  return query ? `${child}?${query}` : child;
}

export function AppSidebar({ email, items }: { email: string; items: AppSidebarItem[] }) {
  const pathname = usePathname();
  const byId = new Map(items.map((item) => [item.id, item]));
  const here =
    items.find((item) => NAV_CHILDREN[item.id]?.length && isCurrent(pathname, item.href))?.id ??
    items.find((item) => NAV_CHILDREN[item.id]?.some((child) => isCurrent(pathname, child.href)))?.id ??
    "";
  const [picked, setPicked] = useState("");
  const openId = picked === "none" ? "" : picked || here;

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-b border-sidebar-border px-4 py-4">
        <Link href="/" className="flex h-8 items-center">
          <img
            src="/brand/logo.png"
            alt="Mendeez"
            className="h-8 w-auto group-data-[collapsible=icon]:hidden dark:invert"
          />
          <img
            src="/brand/mark.png"
            alt="Mendeez"
            className="mx-auto hidden size-8 rounded-md group-data-[collapsible=icon]:block dark:invert"
          />
        </Link>
      </SidebarHeader>
      <SidebarContent>
        {NAV_GROUPS.map((group) => {
          const links = group.ids.flatMap((id) => {
            const item = byId.get(id);
            return item ? [item] : [];
          });
          if (!links.length) return null;
          return (
            <SidebarGroup key={group.label}>
              <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {links.map((item) => {
                    const Icon = NAV_ICONS[item.id] ?? Circle;
                    const children = NAV_CHILDREN[item.id] ?? [];
                    const active = isCurrent(pathname, item.href);
                    const open = children.length > 0 && openId === item.id;
                    return (
                      <SidebarMenuItem key={item.id}>
                        <SidebarMenuButton
                          tooltip={item.title}
                          isActive={active}
                          onClick={children.length ? () => setPicked(item.id) : undefined}
                          className={cn(
                            // the stock hover turns the row near-white and the label near-white with it;
                            // keep a quiet grey wash and leave the text colour alone
                            "hover:bg-foreground/5 hover:text-sidebar-foreground!",
                            active && "hover:bg-sidebar-primary! hover:text-sidebar-primary-foreground!",
                          )}
                          render={<Link href={item.href} />}
                        >
                          <NavIcon Icon={Icon} />
                          <span>{item.title}</span>
                        </SidebarMenuButton>
                        {children.length ? (
                          <SidebarMenuAction
                            aria-label={open ? `Hide ${item.title} pages` : `Show ${item.title} pages`}
                            aria-expanded={open}
                            onClick={() => setPicked(open ? "none" : item.id)}
                          >
                            <ChevronRight
                              className={cn(
                                "transition-transform",
                                // the active row paints the menu button black, so the arrow has to
                                // switch to the on-primary colour or it disappears into the row
                                active ? "text-sidebar-primary-foreground opacity-90" : "text-sidebar-foreground opacity-70",
                                open && "rotate-90",
                              )}
                            />
                          </SidebarMenuAction>
                        ) : null}
                        {open ? (
                          <SidebarMenuSub>
                            {children.map((child) => {
                              const current = pathname === child.href.split("?")[0];
                              return (
                                <SidebarMenuSubItem key={child.href}>
                                  <SidebarMenuSubButton
                                    isActive={current}
                                    className={cn(
                                      "hover:text-sidebar-foreground!",
                                      // the child you are on keeps a tinted row so it stays obvious,
                                      // and it still darkens on hover instead of sitting flat
                                      current
                                        ? "bg-foreground/10! hover:bg-foreground/15!"
                                        : "hover:bg-foreground/5!",
                                    )}
                                    render={<Link href={carryQuery(item.href, child.href)} />}
                                  >
                                    <span>{child.title}</span>
                                    <PendingDot />
                                  </SidebarMenuSubButton>
                                </SidebarMenuSubItem>
                              );
                            })}
                          </SidebarMenuSub>
                        ) : null}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        })}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Feedback"
              isActive={isCurrent(pathname, "/feedback")}
              className={cn(
                "hover:bg-foreground/5 hover:text-sidebar-foreground!",
                isCurrent(pathname, "/feedback") && "hover:bg-sidebar-primary! hover:text-sidebar-primary-foreground!",
              )}
              render={<Link href={isCurrent(pathname, "/feedback") ? "/feedback" : `/feedback?from=${encodeURIComponent(pathname)}`} />}
            >
              <NavIcon Icon={MessageSquare} />
              <span className="text-xs font-medium">Feedback</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="My profile"
              isActive={isCurrent(pathname, "/profile")}
              className={cn(
                "hover:bg-foreground/5 hover:text-sidebar-foreground!",
                isCurrent(pathname, "/profile") && "hover:bg-sidebar-primary! hover:text-sidebar-primary-foreground!",
              )}
              render={<Link href="/profile" />}
            >
              <NavIcon Icon={UserRound} />
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="text-xs font-medium">My profile</span>
                <span className="truncate text-[11px] opacity-70">{email}</span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <form action={logout}>
          <Button variant="outline" size="sm" className="w-full" type="submit">
            <LogOut />
            <span className="group-data-[collapsible=icon]:hidden">Sign out</span>
          </Button>
        </form>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
