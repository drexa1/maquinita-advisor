// noinspection JSUnusedGlobalSymbols
export default function render(container: HTMLElement) {
    container.querySelector<HTMLElement>("[data-message]")!.textContent = "Projections";
}