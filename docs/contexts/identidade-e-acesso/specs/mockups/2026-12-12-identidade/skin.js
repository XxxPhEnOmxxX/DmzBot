// ?skin=midnight|daylight escolhe a skin; ?state=error mostra o estado de erro da tela.
const params = new URLSearchParams(location.search);
document.documentElement.dataset.skin = params.get("skin") === "daylight" ? "daylight" : "midnight";
document.documentElement.dataset.state = params.get("state") ?? "default";
