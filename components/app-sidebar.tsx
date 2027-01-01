"use client";

import { NAV_CHILDREN, NAV_GROUPS, SPINNER } from "@/lib/constants";
import type { AppSidebarItem } from "@/lib/types";
import { Fragment, useState } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Circle, LayoutDashboard, LogOut, MessageSquarePlus } from "lucide-react";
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
  useSidebar,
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

// The name shown on the profile card: the directory name, else the email's first part ("test-superadmin" -> "Test Superadmin").
function displayName(name: string, email: string) {
  const base = name.trim() || email.split("@")[0].replace(/[._-]+/g, " ");
  return base.replace(/\b\w/g, (c) => c.toUpperCase());
}

function initials(name: string) {
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

export function AppSidebar({ email, name = "", items }: { email: string; name?: string; items: AppSidebarItem[] }) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  // on a phone the menu covers the page, so it closes when a link is tapped
  const close = () => setOpenMobile(false);
  const byId = new Map(items.map((item) => [item.id, item]));
  const pagesOf = (item: AppSidebarItem) => (NAV_CHILDREN[item.id] ?? []).filter((child) => !item.hide?.includes(child.href));
  // the screen that lists this very page comes first: the uploader's address is under E-com Ops, its link is not
  const here =
    items.find((item) => pagesOf(item).some((child) => child.href === pathname))?.id ??
    items.find((item) => pagesOf(item).length && isCurrent(pathname, item.href))?.id ??
    items.find((item) => pagesOf(item).some((child) => isCurrent(pathname, child.href)))?.id ??
    "";
  const [picked, setPicked] = useState("");
  const feedbackHere = isCurrent(pathname, "/feedback");
  const profileHere = isCurrent(pathname, "/profile");
  const myHere = isCurrent(pathname, "/my");
  const shown = displayName(name, email);
  const openId = picked === "none" ? "" : picked || here;

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-b border-sidebar-border px-4 py-4">
        <Link href="/" onClick={close} className="flex h-8 items-center">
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
                    const children = pagesOf(item);
                    const active = isCurrent(pathname, item.href);
                    const open = children.length > 0 && openId === item.id;
                    return (
                      <SidebarMenuItem key={item.id}>
                        <SidebarMenuButton
                          tooltip={item.title}
                          isActive={active}
                          onClick={() => {
                            if (children.length) setPicked(item.id);
                            close();
                          }}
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
                            {children.map((child, index) => {
                              const current = pathname === child.href.split("?")[0];
                              return (
                                <Fragment key={child.href}>
                                  {child.section && child.section !== children[index - 1]?.section ? (
                                    <li className="px-2 pt-2 text-xs text-muted-foreground">{child.section}</li>
                                  ) : null}
                                  <SidebarMenuSubItem>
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
                                      render={<Link href={carryQuery(item.href, child.href)} onClick={close} />}
                                    >
                                      <span>{child.title}</span>
                                      <PendingDot />
                                    </SidebarMenuSubButton>
                                  </SidebarMenuSubItem>
                                </Fragment>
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
      <SidebarFooter className="gap-2 border-t border-sidebar-border">
        <SidebarMenu>
          {/* every signed-in person's own page: their shift, tasks, meetings, alerts and pay (app/my) */}
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="My workspace"
              isActive={myHere}
              className={cn(
                "hover:bg-foreground/5 hover:text-sidebar-foreground!",
                myHere && "hover:bg-sidebar-primary! hover:text-sidebar-primary-foreground!",
              )}
              render={<Link href="/my" onClick={close} />}
            >
              <NavIcon Icon={LayoutDashboard} />
              <span>My workspace</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Feedback"
              isActive={feedbackHere}
              className={cn(
                "hover:bg-foreground/5 hover:text-sidebar-foreground!",
                feedbackHere && "hover:bg-sidebar-primary! hover:text-sidebar-primary-foreground!",
              )}
              render={<Link href={feedbackHere ? "/feedback" : `/feedback?from=${encodeURIComponent(pathname)}`} onClick={close} />}
            >
              <NavIcon Icon={MessageSquarePlus} />
              <span>Feedback</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <div className="flex items-center gap-1 rounded-lg bg-foreground/[0.03] p-1 ring-1 ring-sidebar-border group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:p-0 group-data-[collapsible=icon]:ring-0">
          <Link
            href="/profile"
            onClick={close}
            title="My profile"
            aria-current={profileHere ? "page" : undefined}
            className={cn(
              "flex min-w-0 flex-1 items-center gap-2.5 rounded-md p-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
              profileHere ? "bg-sidebar-primary text-sidebar-primary-foreground" : "hover:bg-foreground/5",
              "group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:p-0",
            )}
          >
            <span
              className={cn(
                "grid size-8 flex-none place-items-center rounded-full text-xs font-semibold",
                profileHere ? "bg-sidebar-primary-foreground/20" : "bg-sidebar-primary/15 text-sidebar-primary dark:text-sidebar-foreground",
              )}
            >
              {initials(shown)}
            </span>
            <span className="min-w-0 flex-1 leading-tight group-data-[collapsible=icon]:hidden">
              <span className="block truncate text-sm font-medium">{shown}</span>
              <span className={cn("block truncate text-xs", profileHere ? "opacity-80" : "text-muted-foreground")}>{email}</span>
            </span>
          </Link>
          <form action={logout}>
            <Button variant="ghost" size="icon" type="submit" title="Sign out" aria-label="Sign out" className="text-muted-foreground hover:text-foreground">
              <LogOut />
            </Button>
          </form>
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
