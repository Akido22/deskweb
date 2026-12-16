import "./styles/palette.css";
import "./styles/base.css";
import { runBoot } from "./boot/boot";

const root = document.querySelector<HTMLElement>("#app");

if (root) {
  void runBoot({
    root,
    onReady: (context) => {
      console.info(`DeskWeb ready (VFS backend: ${context.vfsBackend})`);
    },
    onError: (error) => {
      console.error(
        `DeskWeb boot halted: ${error.code} — ${error.message}`,
        error.cause,
      );
    },
  });
}
