export function closeOnEscape(target: HTMLElement, close: () => void): void {
  target.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  });
}

export function closeOnFocusLeave(container: HTMLElement, close: () => void): void {
  container.addEventListener("focusout", (event) => {
    if (!container.contains(event.relatedTarget as Node | null)) close();
  });
}

export function popupToggle(panel: HTMLElement, open: () => void, close: () => void): (e: MouseEvent) => void {
  return (e) => {
    e.stopPropagation();
    if (panel.classList.contains("hidden")) open();
    else close();
  };
}

export function closeOnOutsideClick(panel: HTMLElement, trigger: HTMLElement, close: () => void, alsoInside: () => Node | null | undefined = () => undefined): void {
  document.addEventListener("click", (e) => {
    const target = e.target as Node;
    if (!panel.classList.contains("hidden") && e.target !== trigger && !alsoInside()?.contains(target) && !panel.contains(target)) close();
  });
}
