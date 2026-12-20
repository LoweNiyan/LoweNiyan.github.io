document.querySelector('.hb')?.addEventListener('click', () => {
  const output = document.querySelector('.hr');
  if (output) output.textContent = String(document.body.scrollTop);
});
