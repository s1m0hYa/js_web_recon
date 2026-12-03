const button = document.querySelector("#load-items");
const result = document.querySelector("#result");

button.addEventListener("click", async () => {
  try {
    const response = await fetch("items.json?tag=B&tag=A&q=%2F", { method: "GET" });
    const items = await response.json();
    result.textContent = items.label;
  } catch {
    result.textContent = "자료를 읽을 수 없습니다.";
  }
});
