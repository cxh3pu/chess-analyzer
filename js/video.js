// GM Papi's video lessons in a dialog: watch, then go and practise.
// Videos live in videos/ (made by tools/clips); they stream, and aren't kept offline.

import { $ } from "./util.js";

let onPractise = null;

/** Opens the video `id` (videos/<id>.mp4). `practise` runs when the practise button is pressed. */
export function openVideo(id, name, { practise = null, label = "Practise it" } = {}) {
  const dlg = $("#dlg-video");
  const player = $("#video-player");
  onPractise = practise;
  $("#video-name").textContent = name;
  $("#video-practise").textContent = label;
  $("#video-practise").hidden = !practise;
  player.poster = `videos/${id}.jpg`;
  player.src = `videos/${id}.mp4`;
  dlg.showModal();
  player.play().catch(() => {});
}

function close() {
  $("#video-player").pause();
  $("#dlg-video").close();
}

$("#video-close").onclick = close;
$("#dlg-video").addEventListener("click", (e) => e.target === e.currentTarget && close());
$("#dlg-video").addEventListener("close", () => $("#video-player").pause());
$("#video-practise").onclick = () => {
  const go = onPractise;
  close();
  go?.();
};
