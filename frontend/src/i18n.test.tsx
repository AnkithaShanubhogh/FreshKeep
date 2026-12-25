import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nProvider, useI18n } from "./i18n";

function Sample() {
  const { lang, setLang, t, errorText, locale } = useI18n();
  return (
    <div>
      <p data-testid="lang">{lang}</p>
      <p data-testid="locale">{locale}</p>
      <p data-testid="app-name">{t("app.name")}</p>
      <p data-testid="greeting">{t("alerts.dueInDays", { n: 4 })}</p>
      <p data-testid="err-known">{errorText("INVALID_CREDENTIALS")}</p>
      <p data-testid="err-unknown">{errorText("SOMETHING_UNKNOWN")}</p>
      <button type="button" onClick={() => setLang("kn")}>
        Kannada
      </button>
      <button type="button" onClick={() => setLang("en")}>
        English
      </button>
    </div>
  );
}

describe("i18n", () => {
  it("defaults to English and switches to Kannada with interpolation", async () => {
    const user = userEvent.setup();
    render(
      <I18nProvider>
        <Sample />
      </I18nProvider>,
    );

    expect(screen.getByTestId("lang")).toHaveTextContent("en");
    expect(screen.getByTestId("locale")).toHaveTextContent("en-IN");
    expect(screen.getByTestId("app-name")).toHaveTextContent("FreshKeep");
    expect(screen.getByTestId("greeting").textContent).toContain("4");
    expect(screen.getByTestId("err-known").textContent?.length).toBeGreaterThan(5);

    await user.click(screen.getByRole("button", { name: "Kannada" }));
    expect(screen.getByTestId("lang")).toHaveTextContent("kn");
    expect(screen.getByTestId("locale")).toHaveTextContent("kn-IN");
    expect(screen.getByTestId("app-name")).toHaveTextContent("ಫ್ರೆಶ್‌ಕೀಪ್");
    expect(screen.getByTestId("greeting").textContent).toContain("4");
    expect(screen.getByTestId("err-known").textContent).toMatch(/[\u0C80-\u0CFF]/);
    // Unknown error codes fall back to the generic localized message.
    expect(screen.getByTestId("err-unknown").textContent).toMatch(/[\u0C80-\u0CFF]/);

    await user.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByTestId("lang")).toHaveTextContent("en");
    expect(screen.getByTestId("app-name")).toHaveTextContent("FreshKeep");
  });
});
