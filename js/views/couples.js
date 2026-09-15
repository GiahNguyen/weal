import { store } from "../store.js";
import { el, formatCurrency, icon } from "../utils.js";

const CROP_SIZE = 240;

export function render(container, ctx) {
  const symbol = store.data.settings.symbol;
  const split = store.coupleSplit(ctx.mKey);
  const totalSpending = Object.values(split).reduce((s, v) => s + v.spending, 0) || 1;
  const totalIncome = Object.values(split).reduce((s, v) => s + v.income, 0) || 1;

  function rerender() {
    container.innerHTML = "";
    render(container, ctx);
  }

  // Guided photo picker: a big obvious dropzone first ("drag & drop or
  // browse"), then a Twitter/LinkedIn-style circular crop step (drag to
  // pan, slider to zoom) before saving — replacing the old silent
  // drop-directly-on-a-34px-circle interaction, which nobody could discover.
  function openAvatarModal(person) {
    const backdrop = el("div", { class: "modal-backdrop" });
    const dropStep = el("div", {});
    const cropStep = el("div", { hidden: true });
    const modal = el("div", { class: "modal" }, [
      el("h2", {}, `Photo for ${person}`),
      dropStep,
      cropStep,
      el("div", { class: "modal-actions" }, [
        el("button", { type: "button", class: "btn", onclick: () => backdrop.remove() }, "Cancel"),
      ]),
    ]);
    const actions = modal.querySelector(".modal-actions");

    // ---- step 1: drop / browse ----
    const fileInput = el("input", { type: "file", accept: "image/*", style: "display:none" });
    const dropzone = el("div", { class: "photo-dropzone" }, [
      icon("Camera", { size: 28 }),
      el("div", {}, [el("strong", {}, "Drag & drop a photo here"), el("div", { class: "hint" }, "or click to browse")]),
    ]);
    fileInput.addEventListener("change", (e) => { if (e.target.files[0]) loadFile(e.target.files[0]); });
    dropzone.addEventListener("click", () => fileInput.click());
    let dragDepth = 0;
    dropzone.addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; dropzone.classList.add("drag-over"); });
    dropzone.addEventListener("dragover", (e) => e.preventDefault());
    dropzone.addEventListener("dragleave", (e) => { e.preventDefault(); dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dropzone.classList.remove("drag-over"); });
    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      dragDepth = 0;
      dropzone.classList.remove("drag-over");
      const file = e.dataTransfer.files[0];
      if (file) loadFile(file);
    });
    dropStep.append(dropzone, fileInput);

    function loadFile(file) {
      if (!file.type.startsWith("image/")) { alert(`"${file.name}" doesn't look like an image.`); return; }
      const reader = new FileReader();
      reader.onerror = () => alert("Couldn't read that file.");
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => alert("Couldn't decode that image.");
        img.onload = () => showCropStep(img);
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    }

    // ---- step 2: crop / zoom / pan ----
    function showCropStep(img) {
      dropStep.hidden = true;
      cropStep.hidden = false;
      cropStep.innerHTML = "";

      const coverScale = Math.max(CROP_SIZE / img.naturalWidth, CROP_SIZE / img.naturalHeight);
      let scale = coverScale;
      let offsetX = (CROP_SIZE - img.naturalWidth * scale) / 2;
      let offsetY = (CROP_SIZE - img.naturalHeight * scale) / 2;

      const imgEl = el("img", { src: img.src, draggable: "false" });
      const circle = el("div", { class: "crop-circle" }, [imgEl]);
      const zoomSlider = el("input", { type: "range", min: "100", max: "300", value: "100" });

      function clamp() {
        const dispW = img.naturalWidth * scale;
        const dispH = img.naturalHeight * scale;
        offsetX = Math.min(0, Math.max(CROP_SIZE - dispW, offsetX));
        offsetY = Math.min(0, Math.max(CROP_SIZE - dispH, offsetY));
      }
      function draw() {
        clamp();
        imgEl.style.width = img.naturalWidth * scale + "px";
        imgEl.style.height = img.naturalHeight * scale + "px";
        imgEl.style.left = offsetX + "px";
        imgEl.style.top = offsetY + "px";
      }
      draw();

      let dragging = false, startX = 0, startY = 0, startOffX = 0, startOffY = 0;
      circle.addEventListener("pointerdown", (e) => {
        dragging = true;
        circle.classList.add("dragging");
        circle.setPointerCapture(e.pointerId);
        startX = e.clientX; startY = e.clientY; startOffX = offsetX; startOffY = offsetY;
      });
      circle.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        offsetX = startOffX + (e.clientX - startX);
        offsetY = startOffY + (e.clientY - startY);
        draw();
      });
      const stopDrag = () => { dragging = false; circle.classList.remove("dragging"); };
      circle.addEventListener("pointerup", stopDrag);
      circle.addEventListener("pointercancel", stopDrag);

      zoomSlider.addEventListener("input", () => {
        const cx = offsetX - CROP_SIZE / 2, cy = offsetY - CROP_SIZE / 2; // anchor zoom roughly to center
        const oldScale = scale;
        scale = coverScale * (Number(zoomSlider.value) / 100);
        offsetX = CROP_SIZE / 2 + (cx * scale) / oldScale;
        offsetY = CROP_SIZE / 2 + (cy * scale) / oldScale;
        draw();
      });

      const changePhoto = el("button", { type: "button", class: "btn btn-sm", style: "margin-top:14px" }, "Choose a different photo");
      changePhoto.addEventListener("click", () => { cropStep.hidden = true; dropStep.hidden = false; fileInput.value = ""; buildActions(false); });

      cropStep.append(
        circle,
        el("div", { class: "zoom-row" }, [icon("ZoomOut", { size: 15 }), zoomSlider, icon("ZoomIn", { size: 15 })]),
        el("div", { style: "text-align:center" }, [changePhoto])
      );

      buildActions(true, () => {
        const canvas = document.createElement("canvas");
        canvas.width = CROP_SIZE;
        canvas.height = CROP_SIZE;
        canvas.getContext("2d").drawImage(img, offsetX, offsetY, img.naturalWidth * scale, img.naturalHeight * scale);
        store.setPersonAvatar(person, canvas.toDataURL("image/jpeg", 0.88));
        backdrop.remove();
        rerender();
      });
    }

    function buildActions(showSave, onSave) {
      actions.innerHTML = "";
      actions.appendChild(el("button", { type: "button", class: "btn", onclick: () => backdrop.remove() }, "Cancel"));
      if (showSave) actions.appendChild(el("button", { type: "button", class: "btn btn-primary", onclick: onSave }, "Save photo"));
    }

    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) backdrop.remove(); });
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
  }

  // Displays the stored photo (or a generic person icon) and opens the
  // guided picker on click. The larger (card) size also shows a hover
  // overlay hinting it's clickable, and a small remove badge once a photo
  // is set — the pill-sized version stays plain since a hover icon and a
  // remove badge wouldn't be legible at 18px.
  function avatarEl(person, size) {
    const url = store.data.personAvatars[person];
    const wrapEl = el("div", { style: `position:relative;width:${size}px;height:${size}px;flex-shrink:0` });
    const circle = el("div", {
      class: "row-icon", title: `Change ${person}'s photo`,
      style: `width:${size}px;height:${size}px;cursor:pointer;overflow:hidden`,
      onclick: () => openAvatarModal(person),
    }, url
      ? [el("img", { src: url, style: "width:100%;height:100%;object-fit:cover" })]
      : [icon("User", { size: Math.round(size * 0.5) })]);

    wrapEl.appendChild(circle);

    if (size > 24) {
      wrapEl.appendChild(
        el("div", { class: "avatar-hover-badge" }, [icon("Camera", { size: 14 })])
      );
      if (url) {
        wrapEl.appendChild(
          el("button", {
            class: "avatar-remove", title: `Remove ${person}'s photo`,
            onclick: (e) => { e.stopPropagation(); store.removePersonAvatar(person); rerender(); },
          }, [icon("X", { size: 10 })])
        );
      }
    }
    return wrapEl;
  }

  function openRemovePersonModal(person) {
    const txCount = store.countTransactionsByPerson(person);
    const backdrop = el("div", { class: "modal-backdrop" });
    const wipeCheck = el("input", { type: "checkbox", id: "wipe-tx", style: "width:auto" });
    const modal = el("div", { class: "modal" }, [
      el("h2", {}, `Remove ${person}?`),
      el("p", { class: "hint" }, `They'll stop appearing as a selectable person for new transactions.`),
      txCount
        ? el("div", { style: "margin-top:14px;display:flex;align-items:flex-start;gap:8px" }, [
            wipeCheck,
            el("label", { for: "wipe-tx", style: "margin:0" }, [
              `Also permanently delete all `,
              el("strong", {}, String(txCount)),
              ` transaction${txCount === 1 ? "" : "s"} tagged to ${person}. `,
              el("span", { class: "hint", style: "display:block;margin-top:2px" }, "This cannot be undone — leave unchecked to just remove them from the list and keep their history."),
            ]),
          ])
        : el("p", { class: "hint" }, "They have no transactions in your history."),
      el("div", { class: "modal-actions" }, [
        el("button", { type: "button", class: "btn", onclick: () => backdrop.remove() }, "Cancel"),
        el("button", {
          type: "button", class: "btn btn-danger",
          onclick: () => {
            if (wipeCheck.checked) store.deleteTransactionsByPerson(person);
            store.deletePerson(person);
            backdrop.remove();
            rerender();
          },
        }, "Remove"),
      ]),
    ]);
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) backdrop.remove(); });
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
  }

  const wrap = el("div", {});
  wrap.appendChild(
    el("div", { class: "grid", style: "grid-template-columns:repeat(auto-fit, minmax(240px, 1fr))" }, Object.entries(split).map(([person, v]) =>
      el("div", { class: "card" }, [
        el("div", { style: "display:flex;align-items:center;gap:10px;margin-bottom:12px" }, [
          avatarEl(person, 34),
          el("strong", {}, person),
        ]),
        el("div", { class: "stat-tile" }, [
          el("div", { class: "stat-icon tone-bad" }, [icon("TrendingDown", { size: 16 })]),
          el("div", {}, [
            el("div", { class: "value" }, formatCurrency(v.spending, symbol)),
            el("div", { class: "label" }, `Spending — ${((v.spending / totalSpending) * 100).toFixed(0)}% of household`),
          ]),
        ]),
        el("div", { class: "stat-tile", style: "margin-top:12px" }, [
          el("div", { class: "stat-icon tone-good" }, [icon("TrendingUp", { size: 16 })]),
          el("div", {}, [
            el("div", { class: "value" }, formatCurrency(v.income, symbol)),
            el("div", { class: "label" }, `Income — ${((v.income / totalIncome) * 100).toFixed(0)}% of household`),
          ]),
        ]),
      ])
    ))
  );

  wrap.appendChild(
    el("div", { class: "card", style: "margin-top:16px" }, [
      el("h3", {}, "People"),
      el("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, store.data.people.map((p) =>
        el("span", { class: "pill pill-need", style: "display:inline-flex;align-items:center;gap:6px;padding-left:3px" }, [
          avatarEl(p, 18),
          p,
          store.data.people.length > 1
            ? el("button", {
                class: "pill-remove", title: `Remove ${p}`,
                onclick: () => openRemovePersonModal(p),
              }, [icon("X", { size: 11 })])
            : null,
        ])
      )),
      el("div", { style: "margin-top:12px;display:flex;gap:8px" }, [
        el("input", { type: "text", id: "new-person", placeholder: "Add a person…", style: "width:200px" }),
        el("button", {
          class: "btn btn-sm", onclick: () => {
            const inp = document.getElementById("new-person");
            if (inp.value.trim()) { store.addPerson(inp.value.trim()); rerender(); }
          },
        }, "Add"),
      ]),
    ])
  );

  container.appendChild(wrap);
}
