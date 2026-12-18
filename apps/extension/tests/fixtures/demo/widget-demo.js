/* global document, location, URLSearchParams */
const form = document.querySelector('form');
const status = document.querySelector('#result');
const key = form.elements.namedItem('project');
const initialKey = new URLSearchParams(location.search).get('project');
if (initialKey) key.value = initialKey;

function loadWidget() {
  if (document.querySelector('script[data-project-key]')) return;
  const script = document.createElement('script');
  script.src = 'http://127.0.0.1:4300/markzen.js';
  script.dataset.projectKey = key.value.trim();
  script.dataset.apiOrigin = 'http://127.0.0.1:8000';
  script.onerror = () => {
    status.textContent =
      'Build and serve the widget on port 4300, then try again.';
    script.remove();
  };
  document.body.append(script);
}
form.addEventListener('submit', (event) => {
  event.preventDefault();
  loadWidget();
});
if (initialKey) loadWidget();
document.querySelector('#widget-test-button').addEventListener('click', () => {
  status.textContent = 'The host page button works normally.';
});
