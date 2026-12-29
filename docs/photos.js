// The channel feed supplies the current photo. Keep a same-channel copy for CDN outages.
function sources(account) {
  const backup = account.id === "UCLIATNorMltsja2yGkeu-5A" ? "./avatars/UCLIATNorMltsja2yGkeu-5A.jpg" : "";
  return { backup, url: Promise.resolve(account.avatar || backup) };
}

export function avatar(account = {}) {
  const node = document.createElement("span");
  node.className = "avatar";
  node.setAttribute("aria-hidden", "true");
  node.title = String(account.name || "").trim();
  const initials = node.title
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("")
    .toUpperCase();
  node.dataset.initials = initials || "—";

  function show(src, previous) {
    const image = new Image();
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.decoding = "async";
    image.hidden = true;
    image.onload = () => {
      image.hidden = false;
      previous?.remove();
    };
    image.onerror = () => image.remove();
    image.src = src;
    node.append(image);
    return image;
  }
  const { backup, url } = sources(account);
  const cached = backup ? show(backup) : null;
  url?.then((src) => {
    if (!src) cached?.remove();
    else if (src !== backup) show(src, cached);
  });
  return node;
}
