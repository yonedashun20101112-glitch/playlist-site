// The existing settings control owns authentication and the OAuth handoff.
if(location.hash==="#spotify-settings"){
  document.querySelector('button[data-view="settings"]')?.click();
  const target=document.getElementById("spotifyClientId")?.value?"spotifyConnect":"spotifyClientId";
  if(document.getElementById("authGate")?.classList.contains("hidden"))document.getElementById(target)?.focus();
}
