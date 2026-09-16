import { store } from "../store.js";
import { el, icon } from "../utils.js";

const TYPES = {
  bug: { label: "Bug", color: "var(--red)" },
  issue: { label: "Issue", color: "var(--warning)" },
  idea: { label: "Idea", color: "var(--aqua)" },
};

function typePill(type) {
  const t = TYPES[type] || TYPES.bug;
  return el("span", {
    class: "pill",
    style: `background:color-mix(in srgb, ${t.color} 15%, transparent);color:${t.color}`,
  }, t.label);
}

export function render(container, ctx) {
  const wrap = el("div", {});

  const textInput = el("textarea", { rows: "3", placeholder: "What happened? What did you expect instead?" });
  const typeSelect = el("select", { style: "width:130px" }, [
    el("option", { value: "bug" }, "Bug"),
    el("option", { value: "issue" }, "Issue"),
    el("option", { value: "idea" }, "Idea"),
  ]);
  const addBtn = el("button", { class: "btn btn-primary", type: "button" }, [icon("Plus", { size: 15 }), " Add note"]);

  addBtn.addEventListener("click", () => {
    const text = textInput.value.trim();
    if (!text) return;
    store.addBugNote({ text, type: typeSelect.value });
    textInput.value = "";
    draw();
  });

  const form = el("div", { class: "card", style: "margin-bottom:16px" }, [
    textInput,
    el("div", { style: "margin-top:10px;display:flex;gap:8px;align-items:center" }, [typeSelect, addBtn]),
  ]);

  const list = el("div", { class: "section-block" });
  let editingId = null;

  function draw() {
    list.innerHTML = "";
    const notes = [...store.data.bugNotes].sort((a, b) => b.createdAt - a.createdAt);

    if (!notes.length) {
      list.appendChild(el("div", { class: "empty-state" }, "No notes yet — anything you spot while using the beta goes here."));
      return;
    }

    notes.forEach((note) => {
      if (note.id === editingId) {
        list.appendChild(editRow(note));
        return;
      }
      const row = el("div", { class: "section-row", style: "flex-direction:column;align-items:stretch;gap:8px" }, [
        el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:10px" }, [
          el("div", { style: "display:flex;align-items:center;gap:8px" }, [
            typePill(note.type),
            el("span", { class: "hint", style: "white-space:nowrap" }, new Date(note.createdAt).toLocaleDateString()),
          ]),
          el("div", { style: "display:flex;gap:6px;flex-shrink:0" }, [
            el("button", {
              class: "btn btn-sm",
              onclick: () => { editingId = note.id; draw(); },
            }, [icon("Pencil", { size: 14 })]),
            el("button", {
              class: "btn btn-sm",
              onclick: () => { store.updateBugNote(note.id, { resolved: !note.resolved }); draw(); },
            }, note.resolved ? "Reopen" : "Resolve"),
            el("button", {
              class: "pill-remove",
              onclick: () => { store.deleteBugNote(note.id); draw(); },
            }, [icon("X", { size: 14 })]),
          ]),
        ]),
        el("div", {
          style: note.resolved ? "text-decoration:line-through;color:var(--text-muted)" : "",
        }, note.text),
      ]);
      list.appendChild(row);
    });
  }

  function editRow(note) {
    const editText = el("textarea", { rows: "3", style: "flex:1" }, note.text);
    const editType = el("select", { style: "width:130px" }, Object.keys(TYPES).map((key) =>
      el("option", { value: key, selected: note.type === key ? "selected" : null }, TYPES[key].label)
    ));
    const save = () => {
      const text = editText.value.trim();
      if (!text) return;
      store.updateBugNote(note.id, { text, type: editType.value });
      editingId = null;
      draw();
    };
    return el("div", { class: "section-row", style: "align-items:flex-start" }, [
      editText,
      el("div", { style: "display:flex;flex-direction:column;gap:6px" }, [
        editType,
        el("div", { style: "display:flex;gap:6px" }, [
          el("button", { class: "btn btn-sm btn-primary", type: "button", onclick: save }, "Save"),
          el("button", { class: "btn btn-sm", type: "button", onclick: () => { editingId = null; draw(); } }, "Cancel"),
        ]),
      ]),
    ]);
  }

  wrap.append(
    el("div", { class: "hint", style: "margin-bottom:14px" }, "This is a beta — jot down anything you run into so it can get fixed later. Notes sync across your devices like everything else."),
    form,
    list
  );
  container.appendChild(wrap);
  draw();
}
