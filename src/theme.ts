const requested = new URLSearchParams(location.search).get("scoutTheme");
document.documentElement.dataset.theme =
  requested === "dark" || requested === "light"
    ? requested
    : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
