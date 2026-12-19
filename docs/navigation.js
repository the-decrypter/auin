const button = document.getElementById('nav-toggle');
button.onclick = () => button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
const account = document.getElementById('account-link');
if (sessionStorage.getItem('auin-session')) account.textContent='Manage account';
if (location.pathname.startsWith('/activate')) account.hidden=true;
