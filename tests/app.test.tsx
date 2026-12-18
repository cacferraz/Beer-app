// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "../src/App";

const engine = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), resize: vi.fn(), refill: vi.fn(), setGravity: vi.fn(), level: 0, onLevel: undefined }));
vi.mock("../src/beer", () => ({ BeerEngine: class { constructor() { return engine; } } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("interface", () => {
  it("inicia sem sensores e permite inclinar com teclado", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Encher o copo" }));
    await waitFor(() => expect(engine.refill).toHaveBeenCalled());
    const glass = screen.getByLabelText(/Copo de cerveja/);
    fireEvent.keyDown(glass, { key: "ArrowRight" });
    expect(engine.setGravity).toHaveBeenCalled();
    fireEvent.keyUp(glass, { key: "ArrowRight" });
    expect(engine.setGravity).toHaveBeenLastCalledWith(0, 1);
  });

  it("pede as duas permissões e usa o modo de toque quando são recusadas", async () => {
    const requestOrientation = vi.fn().mockResolvedValue("denied");
    const requestMotion = vi.fn().mockResolvedValue("denied");
    vi.stubGlobal("DeviceOrientationEvent", { requestPermission: requestOrientation });
    vi.stubGlobal("DeviceMotionEvent", { requestPermission: requestMotion });
    try {
      render(<App />);
      fireEvent.click(screen.getByRole("button", { name: "Encher o copo" }));
      expect(requestOrientation).toHaveBeenCalledOnce();
      expect(requestMotion).toHaveBeenCalledOnce();
      await waitFor(() => expect(screen.getByText(/Sem sensor de orientação/)).toBeTruthy());
      expect(engine.refill).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("limpa o motor ao desmontar", () => {
    const view = render(<App />);
    view.unmount();
    expect(engine.stop).toHaveBeenCalled();
  });
});
