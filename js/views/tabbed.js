import { el, icon } from "../utils.js";

// Wraps several existing views as sub-tabs of one sidebar entry. The active
// tab lives in this closure (not inside render()) so it survives the
// re-renders that fire on every store change.
export function makeTabbed(tabs) {
  let active = tabs[0].key;
  function render(container, ctx) {
    container.innerHTML = "";
    const host = el("div", {});
    container.appendChild(el("div", { class: "settings-tabs" }, tabs.map((t) =>
      el("button", {
        type: "button", class: `settings-tab${active === t.key ? " active" : ""}`,
        onclick: () => { active = t.key; render(container, ctx); },
      }, [icon(t.icon, { size: 15 }), t.label])
    )));
    container.appendChild(host);
    tabs.find((t) => t.key === active).mod.render(host, ctx);
  }
  // Lets the guided tour open a specific sub-tab.
  return { render, showTab: (key) => { active = key; } };
}
