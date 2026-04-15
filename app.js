/**
 * Heart Disease Detection — UI Logic
 * Handles form submission, API calls, report display, and 3D updates.
 */

let lastReport = "";

async function analyzeReports() {
  const echoText  = document.getElementById("echoReport").value.trim();
  const angioText = document.getElementById("angioReport").value.trim();

  if (!echoText && !angioText) {
    alert("Please enter at least one report (Echo or Angiography).");
    return;
  }

  // Show loading
  document.getElementById("loadingMsg").classList.remove("hidden");
  document.getElementById("reportOutput").innerHTML = '<div class="placeholder-msg"><div class="spinner" style="width:40px;height:40px;border-width:4px"></div><p>Analyzing cardiac data...</p></div>';
  document.getElementById("copyBtn").classList.add("hidden");
  document.getElementById("diseaseCards").classList.add("hidden");

  try {
    const res = await fetch("/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ echo_report: echoText, angio_report: angioText })
    });

    const data = await res.json();

    if (data.error) {
      showError(data.error);
      return;
    }

    // Update 3D heart colors
    if (data.highlights && typeof updateHeartColors === "function") {
      updateHeartColors(data.highlights);
    }

    // Display report
    lastReport = data.report;
    const reportEl = document.getElementById("reportOutput");
    reportEl.textContent = data.report;
    reportEl.style.color = "#c8d8e8";
    document.getElementById("copyBtn").classList.remove("hidden");

    // Show disease cards
    if (data.diseases && data.diseases.length > 0) {
      renderDiseaseCards(data.diseases);
    }

  } catch (err) {
    showError("Connection error. Make sure the Flask server is running on port 5000.");
  } finally {
    document.getElementById("loadingMsg").classList.add("hidden");
  }
}

function renderDiseaseCards(diseases) {
  const container = document.getElementById("diseaseCards");
  container.innerHTML = "";
  container.classList.remove("hidden");

  diseases.forEach(d => {
    const sev = d.severity ? d.severity.toLowerCase() : "mild";
    const sevClass = sev.includes("severe") || sev.includes("critical") ? "severe"
                   : sev.includes("moderate") ? "moderate" : "mild";

    const card = document.createElement("div");
    card.className = `disease-card ${sevClass}`;
    card.innerHTML = `
      <div class="card-title">${d.condition}</div>
      <div class="card-sev">Severity: ${d.severity}</div>
    `;
    container.appendChild(card);
  });
}

function showError(msg) {
  document.getElementById("reportOutput").innerHTML = `
    <div class="placeholder-msg" style="color:#ef4444">
      <div style="font-size:2rem">⚠️</div>
      <p>${msg}</p>
    </div>`;
}

function copyReport() {
  if (!lastReport) return;
  navigator.clipboard.writeText(lastReport).then(() => {
    const btn = document.getElementById("copyBtn");
    btn.textContent = "✅ Copied!";
    setTimeout(() => { btn.textContent = "📋 Copy Report"; }, 2000);
  });
}

// Allow Enter key in textareas to not submit (natural behavior)
document.addEventListener("keydown", e => {
  if (e.key === "Enter" && e.ctrlKey) {
    analyzeReports();
  }
});
