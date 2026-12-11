(() => {
  const root = document.getElementById("tarushi-account");
  if (!root || root.dataset.ready) return;
  root.dataset.ready = "true";
  const panel = root.querySelector("section");
  const status = root.querySelector("[role=status]");
  const login = root.querySelector("[data-login]");
  const account = root.querySelector("[data-private]");
  const tabs = [...root.querySelectorAll("[data-view]")];
  let busy = false;
  const signIn = login.querySelector("a");
  const pendingKey = "tarushi-sign-in-start";
  const heading = root.querySelector("h1");
  const defaultHeading = heading.textContent;
  login.querySelector("p").textContent =
    "Sign in to view your orders and saved addresses.";
  signIn.textContent = "Continue to sign in";

  // Stop automatic retries when the browser blocks session cookies.
  function startSignIn() {
    if (window.self !== window.top || window.Shopify?.designMode) return false;
    try {
      const lastAttempt = Number(sessionStorage.getItem(pendingKey));
      if (Date.now() - lastAttempt < 120000) return false;
      sessionStorage.setItem(pendingKey, String(Date.now()));
      location.replace(signIn.href);
      return true;
    } catch {
      return false;
    }
  }

  signIn.target = "_top";
  signIn.addEventListener("click", () => {
    try {
      sessionStorage.setItem(pendingKey, String(Date.now()));
    } catch {
      // The link also works without browser storage.
    }
  });

  function add(parent, tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    parent.append(node);
    return node;
  }

  function button(parent, title, click, style = "quiet") {
    const node = add(parent, "button", title, style);
    node.type = "button";
    node.onclick = click;
    return node;
  }

  async function api(action, variables = {}) {
    const response = await fetch("https://my.tarushi.co.in/account/" + action, {
      method: "POST",
      signal: window.AbortSignal?.timeout?.(20000),
      credentials: "include",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(variables),
    });
    if (response.status === 401) {
      const initialVisit = account.hidden && action === "profile";
      panel.replaceChildren();
      account.hidden = true;
      heading.textContent = "Sign in";
      if (initialVisit && startSignIn()) {
        throw new Error("Opening secure sign-in…");
      }
      login.hidden = false;
      throw new Error("");
    }
    const data = await response.json();
    if (!response.ok)
      throw new Error(data.error || "Please reload and try again.");
    return data;
  }

  async function run(task) {
    if (busy) return;
    busy = true;
    status.textContent = account.hidden ? "Checking your session…" : "";
    root.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      status.textContent = (await task()) || "";
    } catch (error) {
      status.textContent =
        error instanceof TypeError || error instanceof SyntaxError
          ? "Account service unavailable. Reload to check your details."
          : error.message;
      if (account.hidden && error.message !== "Opening secure sign-in…") {
        login.hidden = false;
      }
      if (status.textContent) status.scrollIntoView({ block: "nearest" });
    } finally {
      busy = false;
      root.querySelectorAll("button").forEach((b) => (b.disabled = false));
    }
  }

  function saveForm(title, action, view, variables) {
    const form = add(panel, "form");
    form.onsubmit = (event) => {
      event.preventDefault();
      run(async () => {
        await api(action, variables(Object.fromEntries(new FormData(form))));
        panel.replaceChildren();
        await show(view);
        return title + " saved.";
      });
    };
    return form;
  }

  function field(form, label, name, value = "", required = false) {
    const input = add(add(form, "label", label), "input");
    input.name = name;
    input.value = value || "";
    input.required = required;
    input.maxLength = 255;
    return input;
  }

  function profile(data) {
    const fullName = [data.firstName, data.lastName].filter(Boolean).join(" ");
    add(panel, "h2", fullName || "Your profile");
    add(panel, "p", data.emailAddress?.emailAddress);
    button(panel, "Edit details", () => {
      panel.replaceChildren();
      status.textContent = "";
      editProfile(data);
    });
  }

  function editProfile(data) {
    add(panel, "h2", "Personal details");
    add(panel, "p", data.emailAddress?.emailAddress);
    const form = saveForm("Profile", "save", "profile", (values) => values);
    field(form, "First name", "first", data.firstName, true);
    field(form, "Last name", "last", data.lastName);
    add(form, "button", "Save changes", "solid");
    button(form, "Cancel", () => {
      panel.replaceChildren();
      status.textContent = "";
      profile(data);
    });
    form.elements.first.focus();
  }

  function addressForm(address = {}) {
    panel.replaceChildren();
    status.textContent = "";
    add(panel, "h2", address.id ? "Edit address" : "New address");
    const form = saveForm(
      "Address",
      address.id ? "edit" : "create",
      "addresses",
      (values) => {
        const { primary, ...fields } = values;
        if (!fields.zoneCode) delete fields.zoneCode;
        return {
          address: fields,
          id: address.id,
          primary: primary ? true : undefined,
        };
      },
    );
    field(form, "First name", "firstName", address.firstName, true);
    field(form, "Last name", "lastName", address.lastName, true);
    field(form, "Company (optional)", "company", address.company);
    field(form, "Street address", "address1", address.address1, true);
    field(
      form,
      "Apartment or landmark (optional)",
      "address2",
      address.address2,
    );
    field(form, "City", "city", address.city, true);
    const country = root
      .querySelector("template")
      .content.querySelector("select")
      .cloneNode(true);
    add(form, "label", "Country or region").append(country);
    country.value = address.countryCode || "IN";
    const zoneLabel = add(form, "label", "State or province");
    const zone = add(zoneLabel, "select");
    zone.name = "zoneCode";
    function updateZones() {
      const provinces = JSON.parse(
        country.selectedOptions[0]?.dataset.provinces || "[]",
      );
      zone.replaceChildren(new Option("Select state", ""));
      for (const [code, name] of provinces) zone.add(new Option(name, code));
      zoneLabel.hidden = zone.disabled = !provinces.length;
      zone.required = !!provinces.length;
      if (address.countryCode === country.value)
        zone.value = address.zoneCode || "";
    }
    updateZones();
    field(
      form,
      "PIN or postal code",
      "zip",
      address.zip,
      country.value === "IN",
    );
    country.onchange = () => {
      updateZones();
      form.elements.zip.required = country.value === "IN";
    };
    field(
      form,
      "Phone with country code (optional)",
      "phoneNumber",
      address.phoneNumber,
    ).type = "tel";
    const label = add(form, "label");
    const primary = add(label, "input");
    primary.type = "checkbox";
    primary.name = "primary";
    label.append("Use as default address");
    add(form, "button", "Save address", "solid");
    button(form, "Cancel", () => run(() => show("addresses")));
    form.elements.firstName.focus();
  }

  function addressCard(item, primary) {
    const card = add(panel, "article");
    add(
      card,
      "h2",
      [item.firstName, item.lastName].filter(Boolean).join(" ") || "Address",
    );
    if (primary) add(card, "strong", "Default address");
    add(
      card,
      "p",
      [
        item.company,
        item.address1,
        item.address2,
        item.city,
        item.zoneCode,
        item.zip,
        item.countryCode,
      ]
        .filter(Boolean)
        .join(", "),
    );
    if (item.phoneNumber) add(card, "p", item.phoneNumber);
    button(card, "Edit", () => addressForm(item));
    if (!primary)
      button(card, "Delete", () => {
        if (confirm("Delete this address?"))
          run(async () => {
            await api("remove", { id: item.id });
            card.remove();
            await show("addresses");
            return "Address deleted.";
          });
      });
  }

  function orderCard(order) {
    const card = add(panel, "article");
    const price = new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: order.totalPrice.currencyCode,
    });
    add(card, "h2", "Order " + order.name);
    add(
      card,
      "p",
      new Date(order.processedAt).toLocaleDateString("en-IN") +
        " · " +
        price.format(order.totalPrice.amount),
    );
    add(
      card,
      "p",
      [order.financialStatus, order.fulfillmentStatus]
        .filter(Boolean)
        .join(" · ")
        .replaceAll("_", " ")
        .toLowerCase(),
    );
    const details = add(card, "details");
    add(details, "summary", "Order details");
    for (const line of order.lineItems.nodes)
      add(details, "p", line.quantity + " × " + line.title);
    if (order.lineItems.pageInfo.hasNextPage)
      add(details, "p", "See order status for the full list.");
    if (order.statusPageUrl?.startsWith("https://"))
      add(details, "a", "Order status and tracking").href = order.statusPageUrl;
  }

  async function show(view, after = null) {
    const data = await api(view, { after });
    heading.textContent = defaultHeading;
    try {
      sessionStorage.removeItem(pendingKey);
    } catch {
      // Session cookies are managed by the account service.
    }
    account.hidden = false;
    login.hidden = true;
    tabs.forEach((tab) =>
      tab.setAttribute(
        "aria-current",
        tab.dataset.view === view ? "page" : "false",
      ),
    );
    if (!after) panel.replaceChildren();
    else panel.querySelector("[data-more]")?.remove();
    if (view === "profile") return profile(data);
    if (view === "addresses" && !after)
      button(panel, "Add address", () => addressForm(), "solid");
    const { nodes, pageInfo } = data[view];
    if (!nodes.length && !after) {
      add(
        panel,
        "p",
        view === "orders"
          ? "You have no orders yet."
          : "No saved addresses yet.",
      );
      if (view === "orders")
        add(panel, "a", "Explore the collection").href = "/collections/all";
    }
    for (const item of nodes) {
      if (view === "orders") orderCard(item);
      else addressCard(item, item.id === data.defaultAddress?.id);
    }
    if (pageInfo.hasNextPage)
      button(panel, "Show more", () =>
        run(() => show(view, pageInfo.endCursor)),
      ).dataset.more = "";
  }

  for (const tab of tabs) {
    tab.onclick = () => {
      if (tab.getAttribute("aria-current") !== "page" || panel.querySelector("form")) {
        run(() => show(tab.dataset.view));
      }
    };
  }
  window.addEventListener("pagehide", () => {
    account.hidden = true;
    panel.replaceChildren();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) location.reload();
  });
  const flag = new URLSearchParams(location.search).get("signin");
  if (flag) {
    heading.textContent = "Sign in";
    login.hidden = false;
    status.textContent =
      flag === "failed"
        ? "Sign-in could not be completed. Please try again."
        : "Local session closed. Shopify sign-out could not be confirmed.";
  } else run(() => show("profile"));
})();
