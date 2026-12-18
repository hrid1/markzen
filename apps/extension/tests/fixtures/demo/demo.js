/* global document */
const button = document.getElementById('demo-button');
const count = document.getElementById('click-count');
button.addEventListener('click', () => {
  count.value = String(Number(count.value) + 1);
});
