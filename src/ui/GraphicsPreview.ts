export class GraphicsPreview {
  private readonly row = document.createElement('div');
  private readonly before = this.frame('展开时的画面');
  private readonly current = this.frame('当前画面');
  private readonly reference = document.createElement('canvas');
  private zoom?: { dialog: HTMLDialogElement; current: HTMLCanvasElement };
  private next = 0;
  private visible = false;
  private readonly observer = new IntersectionObserver(entries => {
    this.visible = entries[entries.length - 1].isIntersecting;
  });

  constructor() {
    this.row.className = 'graphics-comparison';
    this.current.id = 'graphics-preview';
    const expand = document.createElement('button');
    expand.type = 'button'; expand.textContent = '放大对比';
    expand.setAttribute('aria-haspopup', 'dialog');
    expand.onclick = () => this.expand();
    this.row.append(expand);
  }

  private frame(caption: string, parent = this.row, canvas = document.createElement('canvas')): HTMLCanvasElement {
    const figure = document.createElement('figure'), title = document.createElement('figcaption');
    title.textContent = caption;
    canvas.setAttribute('aria-label', caption);
    figure.append(canvas, title);
    parent.append(figure);
    return canvas;
  }

  private expand(): void {
    const modal = document.createElement('dialog'), stage = document.createElement('div'), footer = document.createElement('div');
    this.frame('展开时的画面', stage, this.reference);
    const current = this.frame('当前画面', stage);
    current.width = 0;
    this.zoom = { dialog: modal, current };
    const split = document.createElement('input'), close = document.createElement('button');
    const hint = document.createElement('span');
    modal.className = 'graphics-zoom';
    modal.setAttribute('aria-label', '放大对比');
    hint.textContent = '拖动分界线或按左右方向键对比画面';
    split.type = 'range'; split.value = '50';
    split.setAttribute('aria-label', hint.textContent);
    split.oninput = () => modal.style.setProperty('--split', split.value + '%');
    modal.style.setProperty('--split', '50%');
    close.type = 'button'; close.textContent = '关闭对比'; close.onclick = () => modal.close();
    stage.append(split);
    footer.append(hint, close);
    modal.append(stage, footer);
    document.body.append(modal);
    modal.onclose = () => {
      if (this.zoom?.dialog === modal) this.zoom = undefined;
      modal.remove();
    };
    modal.showModal();
    split.focus();
  }

  show(help: HTMLDetailsElement): void {
    this.next = 0;
    this.visible = false;
    this.observer.disconnect();
    help.append(this.row);
    this.observer.observe(this.row);
  }

  close(): void {
    this.zoom?.dialog.close();
    this.zoom = undefined;
    this.observer.disconnect();
    this.row.remove();
    this.reference.width = this.before.width = this.current.width = 0;
  }

  private copy(source: HTMLCanvasElement, target: HTMLCanvasElement, large = false): void {
    const scale = Math.min(1, (large ? 1280 : 520) / source.width, (large ? 800 : 320) / source.height);
    const width = Math.max(1, Math.round(source.width * scale)), height = Math.max(1, Math.round(source.height * scale));
    if (width !== target.width || height !== target.height) {
      target.width = width; target.height = height;
    }
    target.getContext('2d')?.drawImage(source, 0, 0, width, height);
  }

  draw(source: HTMLCanvasElement): void {
    if (!source.width || !source.height) return;
    if (!this.next) {
      this.copy(source, this.reference, true);
      this.copy(source, this.before);
      this.copy(this.before, this.current);
      this.next = performance.now() + 200;
    }
    if (this.zoom?.dialog.open) {
      const { dialog, current } = this.zoom;
      if (!current.width) {
        this.copy(source, current, true);
        const ratio = Math.min(this.reference.width / this.reference.height, current.width / current.height);
        dialog.style.setProperty('--aspect', String(ratio));
      }
      return;
    }
    if (!this.visible) return;
    const now = performance.now();
    if (now < this.next) return;
    this.copy(source, this.current);
    this.next = now + 200;
  }
}
