// SelectField uses Radix options; the fixed-height movie list remains native.
export async function selectChoice(control, choice) {
  if (await control.evaluate((element) => element.tagName === "SELECT")) return control.selectOption(choice);
  await control.click();
  const option = typeof choice === "string"
    ? control.page().getByRole("option").and(control.page().locator(`[data-value=${JSON.stringify(choice)}]`))
    : control.page().getByRole("option", { name: choice.label, exact: true });
  const value = await option.getAttribute("data-value");
  await option.click();
  return [value];
}
