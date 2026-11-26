// Clic en el ícono: abre los mensajes de Instagram (o va a la pestaña si ya está abierta).
chrome.action.onClicked.addListener(async () => {
  const [tab] = await chrome.tabs.query({ url: 'https://www.instagram.com/*' });
  if (tab) {
    chrome.tabs.update(tab.id, { active: true });
    if (!/\/direct\//.test(tab.url || '')) chrome.tabs.update(tab.id, { url: 'https://www.instagram.com/direct/inbox/' });
  } else chrome.tabs.create({ url: 'https://www.instagram.com/direct/inbox/' });
});
