import { Container, Graphics, Text, TextStyle, Ticker } from "pixi.js";

// --- Retention Bar Tuning Constants ----------------------------------------------
// Default drain/fill rates (per second) - adjust these to tune game difficulty
export const DEFAULT_DRAIN_RATE = 8; // How fast audience leaves when issues exist
export const DEFAULT_FILL_RATE = 30; // How fast audience returns when issues fixed
export const DEFAULT_CLEAR_BONUS = 8; // Hefty bonus when all issues in a section are cleared (fills bar from most values)

export interface RetentionMeterOptions {
  x: number;
  y: number;
  width: number;
  height: number;
  initialValue?: number;
  minValue?: number;
  maxValue?: number;
  drainRate?: number; // per second
  fillRate?: number; // per second
}

export class RetentionMeter extends Container {
  private _bg!: Graphics;
  private _fill!: Graphics;
  private _glow!: Graphics;
  private _particles!: Graphics;
  private _label!: Text;
  private _valueLabel!: Text;

  private _value: number;        // Internal value (can exceed display max for buffer)
  private _minValue: number;     // Game over threshold (0)
  private _displayMaxValue: number; // Visual cap (100%)
  private _drainRate: number;
  private _fillRate: number;
  private _targetValue: number;  // Smooth interpolation target
  private _gameOver: boolean = false;
  private _paused: boolean = false;
  private _gameOverCallback?: () => void;

  // Visual effects
  private _pulsePhase: number = 0;
  private _warningFlash: number = 0;
  private _particleData: Array<{x: number; y: number; vx: number; vy: number; life: number; maxLife: number; color: number}> = [];

  private readonly _barWidth: number;
  private readonly _barHeight: number;
  private readonly _barX: number;
  private readonly _barY: number;

  constructor(options: RetentionMeterOptions) {
    super();

    this._barWidth = options.width;
    this._barHeight = options.height;
    this._barX = options.x;
    this._barY = options.y;
    this._minValue = options.minValue ?? 0;
    this._displayMaxValue = options.maxValue ?? 100; // Visual cap (100%)
    this._drainRate = options.drainRate ?? DEFAULT_DRAIN_RATE;
    this._fillRate = options.fillRate ?? DEFAULT_FILL_RATE;
    this._value = options.initialValue ?? this._displayMaxValue;
    this._targetValue = this._value;

    this._setupVisuals();
    this._startAnimation();
  }

  private _setupVisuals(): void {
    // Background track
    this._bg = new Graphics();
    this._bg.roundRect(this._barX, this._barY, this._barWidth, this._barHeight, 8);
    this._bg.fill({ color: 0x1a1a2e, alpha: 0.9 });
    this._bg.stroke({ width: 3, color: 0x4a4a6a, alpha: 0.8 });
    this.addChild(this._bg);

    // Fill bar (clipped to background)
    this._fill = new Graphics();
    this.addChild(this._fill);

    // Glow effect on top of fill
    this._glow = new Graphics();
    this.addChild(this._glow);

    // Particle system for visual flair
    this._particles = new Graphics();
    this.addChild(this._particles);

    // Label
    const labelStyle = new TextStyle({
      fontFamily: '"Geist Pixel", monospace',
      fontSize: 18,
      fontWeight: "bold",
      fill: 0xffffff,
      stroke: { color: 0x000000, width: 3 },
    });
    this._label = new Text({ text: "AUDIENCE", style: labelStyle });
    this._label.anchor.set(0.5);
    this._label.x = this._barX + this._barWidth / 2;
    this._label.y = this._barY - 30;
    this.addChild(this._label);

    // Value label
    const valueStyle = new TextStyle({
      fontFamily: '"Geist Pixel", monospace',
      fontSize: 24,
      fontWeight: "bold",
      fill: 0x00ff88,
      stroke: { color: 0x000000, width: 4 },
    });
    this._valueLabel = new Text({ text: `${Math.round(this._value)}%`, style: valueStyle });
    this._valueLabel.anchor.set(0.5);
    this._valueLabel.x = this._barX + this._barWidth / 2;
    this._valueLabel.y = this._barY + this._barHeight + 40;
    this.addChild(this._valueLabel);

    this._updateVisuals();
  }

  private _startAnimation(): void {
    Ticker.shared.add(this._update, this);
  }

  /** While paused the meter freezes, so it can't drain to game over behind the pause screen. */
  public setPaused(paused: boolean): void {
    this._paused = paused;
  }

  private _update(ticker: Ticker): void {
    if (this._gameOver || this._paused) return;

    const dt = ticker.deltaTime / 60; // Convert to seconds at 60fps

    // Smooth interpolation to target value
    const diff = this._targetValue - this._value;
    const speed = diff > 0 ? this._fillRate : this._drainRate;
    this._value += Math.sign(diff) * Math.min(Math.abs(diff), speed * dt);
    // Allow internal value to exceed display max for buffer, but never go below min
    this._value = Math.max(this._value, this._minValue);

    // Update pulse phase for animations
    this._pulsePhase += dt * 3;

    // Warning flash when low
    if (this._value < 25) {
      this._warningFlash += dt * 10;
    } else {
      this._warningFlash = 0;
    }

    // Spawn particles when filling
    if (diff > 0.5) {
      this._spawnParticles();
    }

    // Update particles
    this._updateParticles(dt);

    // Check game over
    if (this._value <= this._minValue && !this._gameOver) {
      this._gameOver = true;
      this._triggerGameOver();
    }

    this._updateVisuals();
  }

  private _spawnParticles(): void {
    // Use display max for visual calculations
    const displayValue = Math.min(this._value, this._displayMaxValue);
    const fillHeight = (displayValue / this._displayMaxValue) * this._barHeight;
    const fillY = this._barY + this._barHeight - fillHeight;

    for (let i = 0; i < 3; i++) {
      this._particleData.push({
        x: this._barX + Math.random() * this._barWidth,
        y: fillY + Math.random() * 20,
        vx: (Math.random() - 0.5) * 20,
        vy: -Math.random() * 50 - 20,
        life: 1,
        maxLife: 1 + Math.random() * 0.5,
        color: Math.random() > 0.5 ? 0x00ff88 : 0xffffaa,
      });
    }
  }

  private _updateParticles(dt: number): void {
    for (let i = this._particleData.length - 1; i >= 0; i--) {
      const p = this._particleData[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 100 * dt; // gravity
      p.life -= dt;

      if (p.life <= 0) {
        this._particleData.splice(i, 1);
      }
    }
  }

  private _updateVisuals(): void {
    // Visual value (hard capped at 100%)
    const displayValue = Math.min(this._value, this._displayMaxValue);
    const ratio = (displayValue - this._minValue) / (this._displayMaxValue - this._minValue);
    const fillHeight = ratio * this._barHeight;
    const fillY = this._barY + this._barHeight - fillHeight;

    // Clear and redraw fill
    this._fill.clear();
    this._fill.roundRect(this._barX + 3, fillY + 3, this._barWidth - 6, fillHeight - 6, 5);

    // Color based on retention level (0-100%)
    let fillColor: number;
    if (ratio > 0.6) {
      fillColor = 0x00cc66; // Green
    } else if (ratio > 0.3) {
      fillColor = 0xffaa00; // Orange
    } else {
      fillColor = 0xff3333; // Red
    }

    this._fill.fill({ color: fillColor, alpha: 0.9 });

    // Pulsing glow on the fill
    this._glow.clear();
    const pulseAlpha = 0.3 + Math.sin(this._pulsePhase) * 0.15;
    const warningPulse = this._warningFlash > 0 ? (0.5 + Math.sin(this._warningFlash) * 0.5) * 0.5 : 0;
    this._glow.roundRect(this._barX + 3, fillY + 3, this._barWidth - 6, fillHeight - 6, 5);
    this._glow.fill({ color: fillColor, alpha: pulseAlpha + warningPulse });

    // Draw particles
    this._particles.clear();
    for (const p of this._particleData) {
      const alpha = p.life / p.maxLife;
      const size = 4 * alpha;
      this._particles.circle(p.x, p.y, size);
      this._particles.fill({ color: p.color, alpha });
    }

    // Update value label (capped at 100%)
    this._valueLabel.text = `${Math.round(displayValue)}%`;
    this._valueLabel.style.fill = ratio > 0.6 ? 0x00ff88 : ratio > 0.3 ? 0xffaa00 : 0xff6666;

    // Pulse the label when low
    if (ratio < 0.25) {
      const labelScale = 1 + Math.sin(this._warningFlash) * 0.1;
      this._valueLabel.scale.set(labelScale);
    } else {
      this._valueLabel.scale.set(1);
    }
  }

  private _triggerGameOver(): void {
    // Flash effect
    this._warningFlash = 100;
    if (this._gameOverCallback) {
      this._gameOverCallback();
    }
  }

  public setValue(value: number): void {
    // Clamp target to display range for smooth interpolation
    this._targetValue = Math.min(Math.max(value, this._minValue), this._displayMaxValue);
  }

  /** Get the internal value (can exceed display max for buffer) */
  public getValue(): number {
    return this._value;
  }

  /** Get the display value (capped at display max) */
  public getDisplayValue(): number {
    return Math.min(this._value, this._displayMaxValue);
  }

  /** Add retention instantly (bypasses smooth interpolation, can exceed display max) */
  public addRetention(amount: number): void {
    this._value += amount;
    this._targetValue += amount; // Let target also increase so bonus is instantly visible
    // Clamp target to visual max (allows overfill up to MAX_DISPLAY_VALUE)
    this._targetValue = Math.min(this._targetValue, this._displayMaxValue);
  }

  public setDrainRate(rate: number): void {
    this._drainRate = rate;
  }

  public setFillRate(rate: number): void {
    this._fillRate = rate;
  }

  public setGameOverCallback(callback: () => void): void {
    this._gameOverCallback = callback;
  }

  public isGameOver(): boolean {
    return this._gameOver;
  }

  public reset(): void {
    this._value = this._displayMaxValue;
    this._targetValue = this._displayMaxValue;
    this._gameOver = false;
    this._warningFlash = 0;
    this._particleData = [];
    this._updateVisuals();
  }

  public destroy(): void {
    Ticker.shared.remove(this._update, this);
    super.destroy();
  }
}

export class DebugSliders extends Container {
  private _sliders: Map<string, { container: Container; label: Text; valueLabel: Text; bar: Graphics; handle: Graphics; min: number; max: number; value: number; callback: (v: number) => void }> = new Map();
  private _dragging: string | null = null;
  private _startY: number = 0;
  private _startValue: number = 0;
  private _boundOnPointerMove: (e: PointerEvent) => void;
  private _boundOnPointerUp: () => void;

  constructor(x: number, y: number, _width: number = 200) {
    super();
    this.x = x;
    this.y = y;
    this.eventMode = "static";
    this.cursor = "default";

    this._boundOnPointerMove = (e: PointerEvent) => this._onPointerMove(e);
    this._boundOnPointerUp = () => this._onPointerUp();
  }

  private _onPointerDown(key: string, globalPoint: { x: number; y: number }): void {
    const slider = this._sliders.get(key);
    if (!slider) return;

    this._dragging = key;
    this._startY = globalPoint.y;
    this._startValue = slider.value;

    window.addEventListener("pointermove", this._boundOnPointerMove);
    window.addEventListener("pointerup", this._boundOnPointerUp);
  }

  private _onPointerMove(e: PointerEvent): void {
    if (!this._dragging) return;

    const slider = this._sliders.get(this._dragging!);
    if (!slider) return;

    const deltaY = this._startY - e.clientY;
    const barHeight = 150;
    const step = (slider.max - slider.min) / barHeight;
    let newValue = this._startValue + deltaY * step;
    newValue = Math.min(Math.max(newValue, slider.min), slider.max);

    this._setSliderValue(this._dragging, newValue);
  }

  private _onPointerUp(): void {
    this._dragging = null;
    window.removeEventListener("pointermove", this._boundOnPointerMove);
    window.removeEventListener("pointerup", this._boundOnPointerUp);
  }

  public addSlider(
    key: string,
    label: string,
    min: number,
    max: number,
    initialValue: number,
    callback: (value: number) => void
  ): void {
    const index = this._sliders.size;
    const sliderX = index * 70 + 10;
    const barHeight = 150;
    const barY = 40;

    const container = new Container();
    container.x = sliderX;
    container.y = 0;

    // Label
    const labelText = new Text({
      text: label,
      style: { fontFamily: '"Geist Pixel", monospace', fontSize: 14, fontWeight: "bold", fill: 0xffffff, stroke: { color: 0x000000, width: 2 } }
    });
    labelText.anchor.set(0.5, 1);
    labelText.x = 100;
    labelText.y = barY - 10;
    container.addChild(labelText);

    // Track
    const track = new Graphics();
    track.roundRect(90, barY, 20, barHeight, 10);
    track.fill({ color: 0x2a2a4a, alpha: 0.9 });
    track.stroke({ width: 2, color: 0x555577 });
    container.addChild(track);

    // Fill
    const fill = new Graphics();
    container.addChild(fill);

    // Handle
    const handle = new Graphics();
    handle.circle(100, barY + barHeight / 2, 16);
    handle.fill({ color: 0x00cc66, alpha: 1 });
    handle.stroke({ width: 3, color: 0xffffff });
    handle.eventMode = "static";
    handle.cursor = "grab";
    handle.on("pointerdown", (e: { global: { x: number; y: number } }) => this._onPointerDown(key, e.global));
    container.addChild(handle);

    // Value label
    const valueLabel = new Text({
      text: initialValue.toFixed(1),
      style: { fontFamily: '"Geist Pixel", monospace', fontSize: 16, fontWeight: "bold", fill: 0x00ff88, stroke: { color: 0x000000, width: 3 } }
    });
    valueLabel.anchor.set(0.5, 0);
    valueLabel.x = 100;
    valueLabel.y = barY + barHeight + 10;
    container.addChild(valueLabel);

    this._sliders.set(key, {
      container,
      label: labelText,
      valueLabel,
      bar: fill,
      handle,
      min,
      max,
      value: initialValue,
      callback,
    });

    this.addChild(container);
    this._updateSliderVisual(key);
  }

  private _updateSliderVisual(key: string): void {
    const slider = this._sliders.get(key);
    if (!slider) return;

    const barHeight = 150;
    const barY = 40;
    const ratio = (slider.value - slider.min) / (slider.max - slider.min);
    const fillHeight = ratio * barHeight;
    const fillY = barY + barHeight - fillHeight;
    const handleY = barY + barHeight - fillHeight;

    // Fill
    slider.bar.clear();
    slider.bar.roundRect(90, fillY, 20, fillHeight, 10);
    slider.bar.fill({ color: 0x00cc66, alpha: 0.8 });

    // Handle
    slider.handle.clear();
    slider.handle.circle(100, handleY, 16);
    slider.handle.fill({ color: 0x00cc66, alpha: 1 });
    slider.handle.stroke({ width: 3, color: 0xffffff });

    // Value label
    slider.valueLabel.text = slider.value.toFixed(1);
  }

  private _setSliderValue(key: string, value: number): void {
    const slider = this._sliders.get(key);
    if (!slider) return;

    slider.value = value;
    this._updateSliderVisual(key);
    slider.callback(value);
  }

  public getValue(key: string): number {
    return this._sliders.get(key)?.value ?? 0;
  }

  public setSliderValue(key: string, value: number): void {
    const slider = this._sliders.get(key);
    if (!slider) return;

    slider.value = Math.min(Math.max(value, slider.min), slider.max);
    this._updateSliderVisual(key);
    slider.callback(slider.value);
  }

  public destroy(): void {
    window.removeEventListener("pointermove", this._boundOnPointerMove);
    window.removeEventListener("pointerup", this._boundOnPointerUp);
    super.destroy();
  }
}

export class GameOverScreen extends Container {
  private _bg!: Graphics;
  private _title!: Text;
  private _message!: Text;
  private _result!: Text;
  private _highScore!: Text;
  private _retryButton!: Container;
  private _onRetry: () => void;
  private _isVisible: boolean = false;
  private _animationTime: number = 0;
  private readonly _appWidth: number;
  private readonly _appHeight: number;

  constructor(appWidth: number, appHeight: number, onRetry: () => void) {
    super();
    this._onRetry = onRetry;
    this._appWidth = appWidth;
    this._appHeight = appHeight;
    this.x = 0;
    this.y = 0;
    this.eventMode = "none"; // Start disabled since screen is initially hidden

    // Full screen dark overlay
    this._bg = new Graphics();
    this._bg.rect(0, 0, appWidth, appHeight);
    this._bg.fill({ color: 0x000000, alpha: 0 });
    this.addChild(this._bg);

    // Title
    const titleStyle = new TextStyle({
      fontFamily: '"Geist Pixel", monospace',
      fontSize: 72,
      fontWeight: "bold",
      fill: 0xff3333,
      stroke: { color: 0x000000, width: 6 },
      align: "center",
    });
    this._title = new Text({ text: "AUDIENCE LOST", style: titleStyle });
    this._title.anchor.set(0.5);
    this._title.x = appWidth / 2;
    this._title.y = appHeight / 2 - 130;
    this.addChild(this._title);

    // Run result: time survived, then either "HIGH SCORE REACHED!" or the song's best time
    this._result = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: '"Geist Pixel", monospace',
        fontSize: 30,
        fontWeight: "bold",
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 4 },
        align: "center",
      }),
    });
    this._result.anchor.set(0.5);
    this._result.x = appWidth / 2;
    this._result.y = appHeight / 2 - 55;
    this.addChild(this._result);

    this._highScore = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: '"Geist Pixel", monospace',
        fontSize: 22,
        fontWeight: "bold",
        fill: 0xaaaaaa,
        stroke: { color: 0x000000, width: 3 },
        align: "center",
      }),
    });
    this._highScore.anchor.set(0.5);
    this._highScore.x = appWidth / 2;
    this._highScore.y = appHeight / 2 - 18;
    this.addChild(this._highScore);

    // Message
    const messageStyle = new TextStyle({
      fontFamily: '"Geist Pixel", monospace',
      fontSize: 28,
      fill: 0xcccccc,
      stroke: { color: 0x000000, width: 3 },
      align: "center",
    });
    this._message = new Text({ text: "The crowd has left the venue...\nPick a song to try again", style: messageStyle });
    this._message.anchor.set(0.5);
    this._message.x = appWidth / 2;
    this._message.y = appHeight / 2 + 45;
    this.addChild(this._message);

    // Retry button
    this._retryButton = new Container();
    this._retryButton.x = appWidth / 2 - 120;
    this._retryButton.y = appHeight / 2 + 130;
    this._retryButton.eventMode = "static";
    this._retryButton.cursor = "pointer";

    const btnBg = new Graphics();
    btnBg.roundRect(0, 0, 240, 60, 10);
    btnBg.fill({ color: 0x00aa44, alpha: 1 });
    btnBg.stroke({ width: 3, color: 0x00ff88 });
    this._retryButton.addChild(btnBg);

    const btnText = new Text({
      text: "SONG SELECT",
      style: { fontFamily: '"Geist Pixel", monospace', fontSize: 28, fontWeight: "bold", fill: 0xffffff, stroke: { color: 0x000000, width: 2 } }
    });
    btnText.anchor.set(0.5);
    btnText.x = 120;
    btnText.y = 30;
    this._retryButton.addChild(btnText);

    this._retryButton.on("pointerover", () => {
      btnBg.clear();
      btnBg.roundRect(0, 0, 240, 60, 10);
      btnBg.fill({ color: 0x00cc55, alpha: 1 });
      btnBg.stroke({ width: 3, color: 0x00ffaa });
    });

    this._retryButton.on("pointerout", () => {
      btnBg.clear();
      btnBg.roundRect(0, 0, 240, 60, 10);
      btnBg.fill({ color: 0x00aa44, alpha: 1 });
      btnBg.stroke({ width: 3, color: 0x00ff88 });
    });

    this._retryButton.on("pointerdown", () => {
      this.hide();
      this._onRetry();
    });

    this.addChild(this._retryButton);

    this._isVisible = false;
    this.alpha = 0;
  }

  /**
   * Sets the run summary shown under the title.
   * @param survived the time survived, e.g. "01:23 (45%)"
   * @param newHighScore whether this run beat the song's previous best
   * @param best the song's best time after this run, e.g. "02:10"
   */
  public setResult(survived: string, newHighScore: boolean, best: string): void {
    this._result.text = `Survived ${survived}`;
    this._result.style.fill = newHighScore ? 0x4ade80 : 0xffffff;
    this._highScore.text = newHighScore ? "HIGH SCORE REACHED!" : `Best: ${best}`;
    this._highScore.style.fill = newHighScore ? 0x4ade80 : 0xaaaaaa;
  }

  public show(): void {
    this._isVisible = true;
    this.eventMode = "static"; // Enable interaction when shown
    this._animationTime = 0;

    // Animate in
    const animateIn = () => {
      if (!this._isVisible) return;
      this._animationTime += 1/60;
      const progress = Math.min(this._animationTime * 2, 1);
      const eased = 1 - Math.pow(1 - progress, 3);

      this._bg.clear();
      this._bg.rect(0, 0, this._appWidth, this._appHeight);
      this._bg.fill({ color: 0x000000, alpha: 0.85 * eased });

      this.alpha = eased;
      this._title.scale.set(0.5 + 0.5 * eased);
      this._message.alpha = eased;
      this._result.alpha = eased;
      this._highScore.alpha = eased;
      this._retryButton.alpha = eased;
      this._retryButton.y = this._appHeight / 2 + 130 - 30 * (1 - eased);

      if (progress < 1) {
        requestAnimationFrame(animateIn);
      }
    };
    animateIn();
  }

  public hide(): void {
    this._isVisible = false;
    this.eventMode = "none"; // Disable interaction when hidden so clicks pass through
    this.alpha = 0;
    this._bg.clear();
    this._bg.rect(0, 0, this._appWidth, this._appHeight);
    this._bg.fill({ color: 0x000000, alpha: 0 });
  }
}

export class WinScreen extends Container {
  private _bg!: Graphics;
  private _title!: Text;
  private _message!: Text;
  private _retryButton!: Container;
  private _onRetry: () => void;
  private _isVisible: boolean = false;
  private _animationTime: number = 0;
  private readonly _appWidth: number;
  private readonly _appHeight: number;

  constructor(appWidth: number, appHeight: number, onRetry: () => void) {
    super();
    this._onRetry = onRetry;
    this._appWidth = appWidth;
    this._appHeight = appHeight;
    this.x = 0;
    this.y = 0;
    this.eventMode = "none";

    // Full screen dark overlay
    this._bg = new Graphics();
    this._bg.rect(0, 0, appWidth, appHeight);
    this._bg.fill({ color: 0x000000, alpha: 0 });
    this.addChild(this._bg);

    // Title - "Encore!" in gold
    const titleStyle = new TextStyle({
      fontFamily: '"Geist Pixel", monospace',
      fontSize: 72,
      fontWeight: "bold",
      fill: 0xffd700,
      stroke: { color: 0x000000, width: 6 },
      align: "center",
    });
    this._title = new Text({ text: "ENCORE!", style: titleStyle });
    this._title.anchor.set(0.5);
    this._title.x = appWidth / 2;
    this._title.y = appHeight / 2 - 80;
    this.addChild(this._title);

    // Subtitle
    const messageStyle = new TextStyle({
      fontFamily: '"Geist Pixel", monospace',
      fontSize: 28,
      fill: 0xcccccc,
      stroke: { color: 0x000000, width: 3 },
      align: "center",
    });
    this._message = new Text({ text: "You made it through the piece", style: messageStyle });
    this._message.anchor.set(0.5);
    this._message.x = appWidth / 2;
    this._message.y = appHeight / 2 + 40;
    this.addChild(this._message);

    // Retry button
    this._retryButton = new Container();
    this._retryButton.x = appWidth / 2 - 120;
    this._retryButton.y = appHeight / 2 + 130;
    this._retryButton.eventMode = "static";
    this._retryButton.cursor = "pointer";

    const btnBg = new Graphics();
    btnBg.roundRect(0, 0, 240, 60, 10);
    btnBg.fill({ color: 0x00aa44, alpha: 1 });
    btnBg.stroke({ width: 3, color: 0x00ff88 });
    this._retryButton.addChild(btnBg);

    const btnText = new Text({
      text: "SONG SELECT",
      style: { fontFamily: '"Geist Pixel", monospace', fontSize: 28, fontWeight: "bold", fill: 0xffffff, stroke: { color: 0x000000, width: 2 } }
    });
    btnText.anchor.set(0.5);
    btnText.x = 120;
    btnText.y = 30;
    this._retryButton.addChild(btnText);

    this._retryButton.on("pointerover", () => {
      btnBg.clear();
      btnBg.roundRect(0, 0, 240, 60, 10);
      btnBg.fill({ color: 0x00cc55, alpha: 1 });
      btnBg.stroke({ width: 3, color: 0x00ffaa });
    });

    this._retryButton.on("pointerout", () => {
      btnBg.clear();
      btnBg.roundRect(0, 0, 240, 60, 10);
      btnBg.fill({ color: 0x00aa44, alpha: 1 });
      btnBg.stroke({ width: 3, color: 0x00ff88 });
    });

    this._retryButton.on("pointerdown", () => {
      this.hide();
      this._onRetry();
    });

    this.addChild(this._retryButton);

    this._isVisible = false;
    this.alpha = 0;
  }

  public show(): void {
    this._isVisible = true;
    this.eventMode = "static";
    this._animationTime = 0;

    // Animate in
    const animateIn = () => {
      if (!this._isVisible) return;
      this._animationTime += 1/60;
      const progress = Math.min(this._animationTime * 2, 1);
      const eased = 1 - Math.pow(1 - progress, 3);

      this._bg.clear();
      this._bg.rect(0, 0, this._appWidth, this._appHeight);
      this._bg.fill({ color: 0x000000, alpha: 0.85 * eased });

      this.alpha = eased;
      this._title.scale.set(0.5 + 0.5 * eased);
      this._message.alpha = eased;
      this._retryButton.alpha = eased;
      this._retryButton.y = this._appHeight / 2 + 130 - 30 * (1 - eased);

      if (progress < 1) {
        requestAnimationFrame(animateIn);
      }
    };
    animateIn();
  }

  public hide(): void {
    this._isVisible = false;
    this.eventMode = "none";
    this.alpha = 0;
    this._bg.clear();
    this._bg.rect(0, 0, this._appWidth, this._appHeight);
    this._bg.fill({ color: 0x000000, alpha: 0 });
  }
}