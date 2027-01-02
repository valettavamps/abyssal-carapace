import { isPhoneLikeDevice } from "@abyssal/shared";

export type HudLayout = "a" | "b" | "c";

export interface TouchMove {
  x: number;
  y: number;
  climb: number;
}

export function queryFlag(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

export function phonePreviewRequested(): boolean {
  const phone = queryFlag("phone");
  const hud = queryFlag("hud");
  return phone === "1" || hud === "a" || hud === "b" || hud === "c";
}

export function detectPhoneLike(): boolean {
  return isPhoneLikeDevice({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    coarsePointer: window.matchMedia?.("(pointer: coarse)")?.matches,
    width: window.innerWidth,
    height: window.innerHeight,
    forcePhone: phonePreviewRequested(),
  });
}

export function resolveHudLayout(): HudLayout {
  const hud = queryFlag("hud");
  if (hud === "b" || hud === "c") return hud;
  return "a";
}

export function applyPhoneShell(phoneLike: boolean, layout: HudLayout): void {
  document.body.classList.toggle("phone-ui", phoneLike);
  document.body.classList.toggle("hud-a", phoneLike && layout === "a");
  document.body.classList.toggle("hud-b", phoneLike && layout === "b");
  document.body.classList.toggle("hud-c", phoneLike && layout === "c");
  document.body.dataset.hud = phoneLike ? layout : "desktop";
  const chrome = document.querySelector<HTMLElement>("#phone-chrome");
  if (chrome) chrome.hidden = !phoneLike;
}

export function mountPhoneControls(options: {
  onMove: (move: TouchMove) => void;
  onMenu: (open: boolean) => void;
  onLock: () => void;
  onFire: () => void;
}): { setMenuOpen: (open: boolean) => void; isMenuOpen: () => boolean } {
  const stick = document.querySelector<HTMLElement>("#touch-stick")!;
  const thumb = document.querySelector<HTMLElement>("#touch-thumb")!;
  const climb = document.querySelector<HTMLButtonElement>("#touch-climb")!;
  const dive = document.querySelector<HTMLButtonElement>("#touch-dive")!;
  const menuBtn = document.querySelector<HTMLButtonElement>("#phone-menu")!;
  const closeBtn = document.querySelector<HTMLButtonElement>("#phone-menu-close")!;
  const lockBtn = document.querySelector<HTMLButtonElement>("#touch-lock")!;
  const fireBtn = document.querySelector<HTMLButtonElement>("#touch-fire")!;
  const state: TouchMove = { x: 0, y: 0, climb: 0 };
  let menuOpen = false;
  let stickPointer: number | null = null;

  const emit = () => options.onMove({ ...state });

  const setMenuOpen = (open: boolean) => {
    menuOpen = open;
    document.body.classList.toggle("phone-menu-open", open);
    menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    options.onMenu(open);
  };

  const resetStick = () => {
    state.x = 0;
    state.y = 0;
    thumb.style.transform = "translate(-50%, -50%)";
    stick.classList.remove("active");
    emit();
  };

  const moveStick = (event: PointerEvent) => {
    const rect = stick.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const max = rect.width * 0.36;
    let dx = event.clientX - cx;
    let dy = event.clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > max && len > 0) {
      dx = (dx / len) * max;
      dy = (dy / len) * max;
    }
    state.x = dx / max;
    state.y = -dy / max;
    thumb.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    stick.classList.add("active");
    emit();
  };

  stick.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    stickPointer = event.pointerId;
    stick.setPointerCapture(event.pointerId);
    moveStick(event);
  });
  stick.addEventListener("pointermove", (event) => {
    if (stickPointer !== event.pointerId) return;
    event.preventDefault();
    moveStick(event);
  });
  const endStick = (event: PointerEvent) => {
    if (stickPointer !== event.pointerId) return;
    stickPointer = null;
    resetStick();
  };
  stick.addEventListener("pointerup", endStick);
  stick.addEventListener("pointercancel", endStick);

  const holdClimb = (value: number) => {
    state.climb = value;
    emit();
  };
  const bindHold = (btn: HTMLButtonElement, value: number) => {
    const start = (event: PointerEvent) => {
      event.preventDefault();
      event.stopPropagation();
      btn.setPointerCapture(event.pointerId);
      holdClimb(value);
    };
    const stop = (event: PointerEvent) => {
      event.preventDefault();
      holdClimb(0);
    };
    btn.addEventListener("pointerdown", start);
    btn.addEventListener("pointerup", stop);
    btn.addEventListener("pointercancel", stop);
    btn.addEventListener("pointerleave", () => {
      if (state.climb === value) holdClimb(0);
    });
  };
  bindHold(climb, 1);
  bindHold(dive, -1);

  menuBtn.addEventListener("click", () => setMenuOpen(!menuOpen));
  closeBtn.addEventListener("click", () => setMenuOpen(false));
  document.querySelectorAll<HTMLButtonElement>("[data-phone-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.phoneTab;
      document.body.classList.toggle("phone-show-right", tab === "right");
      document.body.classList.toggle("phone-show-map", tab === "map");
    });
  });
  lockBtn.addEventListener("click", () => options.onLock());
  fireBtn.addEventListener("click", () => options.onFire());

  return {
    setMenuOpen,
    isMenuOpen: () => menuOpen,
  };
}
