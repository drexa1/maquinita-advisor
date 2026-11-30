import type {WidgetPreferences} from "./types/global";

// Deliberately synthetic data: this first milestone proves the desktop surface.
const markets = [
    { symbol: 'VGWD.DE', type: 'Dist', name: 'Global dividend equities', price: '€83.50', change: '+0.38%', up: true, seed: 11, trend: .45 },
    { symbol: 'IMAE.NL', type: 'Acc', name: 'European equities', price: '€105.20', change: '+0.42%', up: true, seed: 24, trend: .62 },
    { symbol: 'BTC-EUR', type: '', name: 'Bitcoin / Euro', price: '€54,338.67', change: '−0.83%', up: false, seed: 9, trend: -.22 },
    { symbol: 'GLD', type: '', name: 'Gold', price: '$331.39', change: '−0.86%', up: false, seed: 41, trend: -.48 },
];

function chart(market: typeof markets[number], index: number) {
    let seed = market.seed;
    let value = 0;
    const values = Array.from({ length: 150 }, (_, i) => {
        seed = (seed * 16807) % 2147483647;
        value += (seed / 2147483647 - .5) * 3 + market.trend * .23;
        return value + Math.sin(i / 13) * 2.5;
    });
    const low = Math.min(...values) - 2;
    const range = Math.max(...values) - low + 2;
    const points = values.map((value, i) => `${(i / 149 * 360).toFixed(2)},${(65 - (value - low) / range * 60).toFixed(2)}`);
    const color = market.up ? '#48d58b' : '#ff655d';
    return `<svg class="chart" viewBox="0 0 360 72" preserveAspectRatio="none" role="img" aria-label="Illustrative six month ${market.symbol} chart">
        <defs><linearGradient id="fill-${index}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity=".30"/><stop offset="100%" stop-color="${color}" stop-opacity=".015"/></linearGradient></defs>
        <path class="grid" d="M0 24H360M0 53H360M90 0V72M270 0V72"/>
        <path d="M${points.join(' L')} L360,72 L0,72 Z" fill="url(#fill-${index})"/>
        <path class="line" d="M${points.join(' L')}"/>
    </svg>`;
}

document.querySelector<HTMLElement>('#markets')!.innerHTML = markets.map((market, index) => `
    <article class="market-card ${market.up ? '' : 'negative'}" title="Illustrative data · drag to move">
        <div class="market-top"><div class="symbol"><i></i>${market.symbol} ${market.type ? `<small>(${market.type})</small>` : ''}</div><span class="quote">${market.price}</span></div>
        <div class="market-meta"><span>${market.name}</span><span class="change">${market.up ? '↑' : '↓'} ${market.change}</span></div>
        ${chart(market, index)}
        <div class="chart-labels"><span>Dec 1</span><span>6 MONTHS</span><span>Jun 5</span></div>
    </article>`).join('');

let preferences: WidgetPreferences;
function renderPreferences(value: WidgetPreferences) {
    preferences = value;
    document.documentElement.style.setProperty('--panel-opacity', String(value.opacity));
    document.querySelector<HTMLInputElement>('#opacity')!.value = String(Math.round(value.opacity * 100));
    document.querySelector<HTMLOutputElement>('#opacity-value')!.value = `${Math.round(value.opacity * 100)}%`;
    document.querySelector<HTMLElement>('#pin')!.setAttribute('aria-pressed', String(value.pinned));
    document.querySelector<HTMLInputElement>('#frost')!.checked = value.frosted;
    document.querySelector<HTMLInputElement>('#frost')!.disabled = !value.supportsFrost;
    document.querySelector<HTMLElement>('#frost-note')!.textContent = value.supportsFrost
        ? 'Native blur behind the window. Turn off for clear translucency.'
        : 'Clear translucency is active. Native blur requires macOS or Windows 11 (22621+). Linux blur is managed by your compositor.';
}
const settings = document.querySelector<HTMLElement>('#settings')!;
const settingsToggle = document.querySelector<HTMLElement>('#settings-toggle')!;
function showSettings(show: boolean) {
    settings.hidden = !show;
    settingsToggle.setAttribute('aria-expanded', String(show));
    (show ? document.querySelector<HTMLInputElement>('#opacity')! : settingsToggle).focus();
}
settingsToggle.addEventListener('click', () => showSettings(Boolean(settings.hidden)));
document.querySelector<HTMLElement>('#settings-close')!.addEventListener('click', () => showSettings(false));
document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !settings.hidden) showSettings(false); });
document.querySelector<HTMLElement>('#pin')!.addEventListener('click', async () => renderPreferences(await window.widget.update({ pinned: !preferences.pinned })));
document.querySelector<HTMLElement>('#minimize')!.addEventListener('click', () => window.widget.minimize());
document.querySelector<HTMLElement>('#close')!.addEventListener('click', () => window.widget.close());
let opacityTimer: ReturnType<typeof setTimeout>;
document.querySelector<HTMLInputElement>('#opacity')!.addEventListener('input', (event) => {
    const opacity = Number((event.currentTarget as HTMLInputElement).value) / 100;
    document.documentElement.style.setProperty('--panel-opacity', String(opacity));
    document.querySelector<HTMLOutputElement>('#opacity-value')!.value = `${Math.round(opacity * 100)}%`;
    clearTimeout(opacityTimer);
    opacityTimer = setTimeout(async () => renderPreferences(await window.widget.update({ opacity })), 100);
});
document.querySelector<HTMLInputElement>('#frost')!.addEventListener('change', async (event) => renderPreferences(await window.widget.update({ frosted: (event.currentTarget as HTMLInputElement).checked })));
window.widget.preferences().then(renderPreferences);