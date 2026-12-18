// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BeerEngine } from "../src/beer";

let engine: BeerEngine;
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
  engine = new BeerEngine(document.createElement("canvas"));
});

describe("simulação", () => {
  it.each([60, 120, 144])("enche num ecrã de %i Hz", (hz) => {
    engine.refill();
    for (let i = 0; i < hz * 5; i++) engine["update"](1 / hz);
    expect(engine.level).toBeCloseTo(1, 3);
  });

  it("comunica as transições de enchimento mesmo sem mudar a percentagem", () => {
    const onLevel = vi.fn();
    engine.onLevel = onLevel;
    engine["update"](1 / 120);
    engine.refill();
    expect(onLevel).toHaveBeenLastCalledWith(0, true);
    for (let i = 0; i < 600; i++) engine["update"](1 / 120);
    expect(onLevel).toHaveBeenLastCalledWith(1, false);
  });

  it("conserva o volume em pé e esvazia ao inverter", () => {
    engine.refill();
    for (let i = 0; i < 300; i++) engine["update"](1 / 60);
    const full = engine.level;
    for (let i = 0; i < 60; i++) engine["update"](1 / 60);
    expect(engine.level).toBeCloseTo(full, 5);
    engine.setGravity(0, -1);
    for (let i = 0; i < 300; i++) engine["update"](1 / 60);
    expect(engine.level).toBe(0);
  });
});
