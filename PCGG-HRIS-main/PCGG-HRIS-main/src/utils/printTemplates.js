/**
 * Print Templates for CS Forms
 * Properly formatted for A4 / Short Bond Paper (8.5" x 11")
 */

// Escape a value for safe interpolation into generated HTML. The print window
// is same-origin, so unescaped employee/PDS data would be a stored-XSS vector
// (a malicious PDS field could run script and read the session token).
export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// Common print styles for all CS Forms
const PRINT_STYLES = `
  @page {
    size: 8.5in 11in;
    margin: 0.4in 0.6in;
  }
  
  @media print {
    body { margin: 0; padding: 0; }
    .no-print { display: none !important; }
  }
  
  body {
    font-family: Arial, sans-serif;
    font-size: 9pt;
    line-height: 1.2;
    color: #000;
    background: white;
  }
  
  .form-header {
    text-align: center;
    margin-bottom: 8pt;
  }
  
  .form-title {
    font-size: 13pt;
    font-weight: bold;
    margin: 2pt 0;
  }
  
  .form-subtitle {
    font-size: 8pt;
    margin: 2pt 0;
  }
  
  .section-title {
    background: #e0e0e0;
    padding: 3pt 5pt;
    font-weight: bold;
    font-size: 9pt;
    margin: 6pt 0 3pt 0;
    border: 1px solid #000;
  }
  
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 3pt 0;
    font-size: 8pt;
  }
  
  th, td {
    border: 1px solid #000;
    padding: 2pt 4pt;
    vertical-align: top;
  }
  
  th {
    background: #f0f0f0;
    font-weight: bold;
    text-align: left;
    font-size: 7pt;
  }
  
  .field-label {
    font-size: 7pt;
    color: #666;
    display: block;
    margin-bottom: 1pt;
  }
  
  .field-value {
    font-size: 8pt;
    font-weight: 500;
    border-bottom: 1px solid #000;
    min-height: 12pt;
    display: inline-block;
    padding: 0 2pt;
  }
  
  .signature-line {
    border-top: 1px solid #000;
    margin-top: 20pt;
    padding-top: 3pt;
    text-align: center;
  }
  
  .checkbox {
    display: inline-block;
    width: 10pt;
    height: 10pt;
    border: 1px solid #000;
    margin-right: 3pt;
    vertical-align: middle;
  }
  
  .checkbox.checked::after {
    content: "✓";
    font-size: 8pt;
    font-weight: bold;
  }
  
  .compact-table {
    font-size: 7pt;
  }
  
  .compact-table th,
  .compact-table td {
    padding: 1pt 3pt;
  }
`

/**
 * Generate CS Form No. 212 (Personal Data Sheet)
 * Optimized for 1-2 pages on Short Bond Paper
 */
export function generatePDSForm(employee) {
  const pds = employee.pds || {}
  
  const formatAddress = (addr) => {
    if (!addr) return ''
    return esc(`${addr.house_no || ''} ${addr.street || ''}, ${addr.subdivision || ''}, ${addr.barangay || ''}, ${addr.city_municipality || ''}, ${addr.province || ''} ${addr.zip_code || ''}`.trim())
  }

  const educationRows = (pds.education || []).filter(edu => edu.school).map(edu => `
    <tr>
      <td style="font-size: 7pt;">${esc(edu.level)}</td>
      <td style="font-size: 7pt;">${esc(edu.school)}</td>
      <td style="font-size: 7pt;">${esc(edu.course)}</td>
      <td style="text-align: center; font-size: 7pt;">${esc(edu.from_year)}</td>
      <td style="text-align: center; font-size: 7pt;">${esc(edu.to_year)}</td>
      <td style="text-align: center; font-size: 7pt;">${esc(edu.units_earned)}</td>
      <td style="text-align: center; font-size: 7pt;">${esc(edu.year_graduated)}</td>
      <td style="font-size: 7pt;">${esc(edu.scholarship)}</td>
    </tr>
  `).join('')

  const childrenRows = (pds.children || []).slice(0, 12).map(child => `
    <tr>
      <td style="font-size: 7pt;">${esc(child.name)}</td>
      <td style="text-align: center; font-size: 7pt;">${esc(child.date_of_birth)}</td>
    </tr>
  `).join('')

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>CS Form No. 212 – Personal Data Sheet</title>
  <style>
    ${PRINT_STYLES}
  </style>
</head>
<body>
  <div class="form-header">
    <div style="display: flex; align-items: center; justify-content: center; margin-bottom: 6pt;">
      <img src="/pcgg-logo.png" alt="PCGG Logo" style="height: 45px; margin-right: 10pt;" />
      <div style="text-align: center;">
        <div style="font-size: 10pt; margin-bottom: 1pt;">Republic of the Philippines</div>
        <div style="font-size: 11pt; font-weight: bold; margin-bottom: 1pt;">PRESIDENTIAL COMMISSION ON GOOD GOVERNMENT</div>
      </div>
    </div>
    <div class="form-title">PERSONAL DATA SHEET</div>
    <div class="form-subtitle">CS Form No. 212 (Revised 2026)</div>
    <div style="font-size: 7pt; margin-top: 3pt; font-style: italic;">
      WARNING: Any misrepresentation made in the Personal Data Sheet and the Work Experience Sheet shall cause the filing of administrative/criminal case/s against the person concerned.
    </div>
  </div>

  <div class="section-title">I. PERSONAL INFORMATION</div>

  <table class="compact-table">
    <tr>
      <td style="width: 20%;">
        <span class="field-label">1. SURNAME</span>
        <div class="field-value" style="width: 100%;">${esc(employee.last_name)}</div>
      </td>
      <td style="width: 20%;">
        <span class="field-label">2. FIRST NAME</span>
        <div class="field-value" style="width: 100%;">${esc(employee.first_name)}</div>
      </td>
      <td style="width: 20%;">
        <span class="field-label">MIDDLE NAME</span>
        <div class="field-value" style="width: 100%;">${esc(pds.middle_name)}</div>
      </td>
      <td style="width: 20%;">
        <span class="field-label">NAME EXTENSION</span>
        <div class="field-value" style="width: 100%;">${esc(pds.name_extension)}</div>
      </td>
      <td style="width: 20%;">
        <span class="field-label">3. DATE OF BIRTH</span>
        <div class="field-value" style="width: 100%;">${esc(pds.date_of_birth)}</div>
      </td>
    </tr>
  </table>

  <table class="compact-table">
    <tr>
      <td style="width: 25%;">
        <span class="field-label">4. PLACE OF BIRTH</span>
        <div class="field-value">${esc(pds.place_of_birth)}</div>
      </td>
      <td style="width: 15%;">
        <span class="field-label">5. SEX</span>
        <div class="field-value">${esc(pds.sex)}</div>
      </td>
      <td style="width: 20%;">
        <span class="field-label">6. CIVIL STATUS</span>
        <div class="field-value">${esc(pds.civil_status)}</div>
      </td>
      <td style="width: 10%;">
        <span class="field-label">7. HEIGHT (cm)</span>
        <div class="field-value">${esc(pds.height_cm)}</div>
      </td>
      <td style="width: 10%;">
        <span class="field-label">8. WEIGHT (kg)</span>
        <div class="field-value">${esc(pds.weight_kg)}</div>
      </td>
      <td style="width: 10%;">
        <span class="field-label">9. BLOOD TYPE</span>
        <div class="field-value">${esc(pds.blood_type)}</div>
      </td>
      <td style="width: 10%;">
        <span class="field-label">16. CITIZENSHIP</span>
        <div class="field-value">${esc(pds.citizenship || 'Filipino')}</div>
      </td>
    </tr>
  </table>

  <table class="compact-table">
    <tr>
      <td style="width: 16.66%;">
        <span class="field-label">10. UMID ID NO.</span>
        <div class="field-value">${esc(pds.umid_id)}</div>
      </td>
      <td style="width: 16.66%;">
        <span class="field-label">11. PAG-IBIG ID NO.</span>
        <div class="field-value">${esc(pds.pagibig_id)}</div>
      </td>
      <td style="width: 16.66%;">
        <span class="field-label">12. PHILHEALTH NO.</span>
        <div class="field-value">${esc(pds.philhealth_no)}</div>
      </td>
      <td style="width: 16.66%;">
        <span class="field-label">13. SSS NO. / GSIS BP NO.</span>
        <div class="field-value">${esc(pds.sss_no || pds.gsis_no)}</div>
      </td>
      <td style="width: 16.66%;">
        <span class="field-label">14. TIN NO.</span>
        <div class="field-value">${esc(pds.tin_no)}</div>
      </td>
      <td style="width: 16.66%;">
        <span class="field-label">15. AGENCY EMPLOYEE NO.</span>
        <div class="field-value">${esc(employee.emp_id)}</div>
      </td>
    </tr>
  </table>

  <table class="compact-table">
    <tr>
      <td colspan="3">
        <span class="field-label">17. RESIDENTIAL ADDRESS</span>
        <div class="field-value" style="width: 100%;">${formatAddress(pds.residential_address)}</div>
      </td>
    </tr>
    <tr>
      <td colspan="3">
        <span class="field-label">18. PERMANENT ADDRESS</span>
        <div class="field-value" style="width: 100%;">${formatAddress(pds.permanent_address)}</div>
      </td>
    </tr>
  </table>

  <table class="compact-table">
    <tr>
      <td style="width: 25%;">
        <span class="field-label">19. TELEPHONE NO.</span>
        <div class="field-value">${esc(pds.telephone_no)}</div>
      </td>
      <td style="width: 25%;">
        <span class="field-label">20. MOBILE NO.</span>
        <div class="field-value">${esc(pds.mobile_no)}</div>
      </td>
      <td style="width: 50%;">
        <span class="field-label">21. E-MAIL ADDRESS</span>
        <div class="field-value">${esc(employee.email)}</div>
      </td>
    </tr>
  </table>

  <div class="section-title">II. FAMILY BACKGROUND</div>

  <table class="compact-table">
    <tr>
      <th colspan="4" style="text-align: center;">22. SPOUSE'S INFORMATION</th>
    </tr>
    <tr>
      <td style="width: 20%;">
        <span class="field-label">SURNAME</span>
        <div class="field-value">${esc(pds.spouse?.surname)}</div>
      </td>
      <td style="width: 20%;">
        <span class="field-label">FIRST NAME</span>
        <div class="field-value">${esc(pds.spouse?.first_name)}</div>
      </td>
      <td style="width: 20%;">
        <span class="field-label">MIDDLE NAME</span>
        <div class="field-value">${esc(pds.spouse?.middle_name)}</div>
      </td>
      <td style="width: 40%;">
        <span class="field-label">OCCUPATION</span>
        <div class="field-value">${esc(pds.spouse?.occupation)}</div>
      </td>
    </tr>
    <tr>
      <td colspan="2">
        <span class="field-label">EMPLOYER/BUSINESS NAME</span>
        <div class="field-value">${esc(pds.spouse?.employer)}</div>
      </td>
      <td colspan="2">
        <span class="field-label">BUSINESS ADDRESS</span>
        <div class="field-value">${esc(pds.spouse?.business_address)}</div>
      </td>
    </tr>
  </table>

  <table class="compact-table">
    <tr>
      <th colspan="2" style="text-align: center;">23. NAME OF CHILDREN (Write full name and list all)</th>
    </tr>
    <tr>
      <th style="width: 70%;">NAME</th>
      <th style="width: 30%; text-align: center;">DATE OF BIRTH (mm/dd/yyyy)</th>
    </tr>
    ${childrenRows || '<tr><td colspan="2" style="text-align: center; color: #999; font-size: 7pt;">None</td></tr>'}
  </table>

  <table class="compact-table">
    <tr>
      <th colspan="2" style="text-align: center;">24. FATHER'S NAME</th>
      <th colspan="2" style="text-align: center;">25. MOTHER'S MAIDEN NAME</th>
    </tr>
    <tr>
      <td style="width: 25%;">
        <span class="field-label">SURNAME</span>
        <div class="field-value">${esc(pds.father?.surname)}</div>
      </td>
      <td style="width: 25%;">
        <span class="field-label">FIRST NAME</span>
        <div class="field-value">${esc(pds.father?.first_name)}</div>
      </td>
      <td style="width: 25%;">
        <span class="field-label">SURNAME</span>
        <div class="field-value">${esc(pds.mother?.surname)}</div>
      </td>
      <td style="width: 25%;">
        <span class="field-label">FIRST NAME</span>
        <div class="field-value">${esc(pds.mother?.first_name)}</div>
      </td>
    </tr>
  </table>

  <div class="section-title">III. EDUCATIONAL BACKGROUND</div>

  <table class="compact-table">
    <tr>
      <th style="width: 12%;">LEVEL</th>
      <th style="width: 25%;">NAME OF SCHOOL</th>
      <th style="width: 25%;">BASIC EDUCATION/DEGREE/COURSE</th>
      <th style="width: 8%;">FROM</th>
      <th style="width: 8%;">TO</th>
      <th style="width: 8%;">UNITS EARNED</th>
      <th style="width: 8%;">YEAR GRADUATED</th>
      <th style="width: 6%;">SCHOLARSHIP/HONORS</th>
    </tr>
    ${educationRows}
  </table>

  <div style="margin-top: 15pt; display: grid; grid-template-columns: 1fr 1fr; gap: 15pt;">
    <div>
      <div class="signature-line">
        <div style="font-size: 9pt; font-weight: bold;">${esc(employee.first_name)} ${esc(employee.last_name)}</div>
        <div style="font-size: 7pt; margin-top: 1pt;">Signature</div>
      </div>
    </div>
    <div>
      <div class="signature-line">
        <div style="font-size: 9pt; font-weight: bold;">${new Date().toISOString().split('T')[0]}</div>
        <div style="font-size: 7pt; margin-top: 1pt;">Date</div>
      </div>
    </div>
  </div>

  <div style="margin-top: 12pt; font-size: 7pt; text-align: center; color: #666;">
    CS Form No. 212 (Revised 2026) | Presidential Commission on Good Government
  </div>
</body>
</html>`
}


/**
 * Generate formal report print template
 * @param {Object} options - Report configuration
 * @param {string} options.title - Report title
 * @param {string} options.subtitle - Report subtitle/description
 * @param {Array} options.data - Array of data objects
 * @param {Array} options.columns - Column definitions [{key, label, format}]
 * @param {Object} options.summary - Optional summary data
 * @param {string} options.filters - Optional filter description
 */
export function generateFormalReport({ title, subtitle, data, columns, summary, filters }) {
  const currentDate = new Date().toLocaleDateString('en-PH', { 
    year: 'numeric', 
    month: 'long', 
    day: 'numeric' 
  })
  
  const currentTime = new Date().toLocaleTimeString('en-PH', {
    hour: '2-digit',
    minute: '2-digit'
  })

  // Build table rows
  const tableRows = data.map((row, index) => {
    const cells = columns.map(col => {
      let value = row[col.key]
      if (col.format) {
        value = col.format(value, row)
      }
      return `<td>${esc(value ?? '—')}</td>`
    }).join('')
    return `<tr><td style="text-align: center;">${index + 1}</td>${cells}</tr>`
  }).join('')

  // Build summary section if provided
  const summarySection = summary ? `
    <div class="summary-section">
      <div class="section-title">SUMMARY</div>
      <table>
        <tbody>
          ${Object.entries(summary).map(([label, value]) => `
            <tr>
              <td style="width: 70%; font-weight: bold; background: #f9f9f9;">${esc(label)}</td>
              <td style="width: 30%; text-align: right; font-weight: bold;">${esc(value)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  ` : ''

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>${esc(title)}</title>
      <style>
        @page {
          size: 8.5in 11in;
          margin: 0.5in 0.6in;
        }
        
        @media print {
          body { margin: 0; padding: 0; }
          .no-print { display: none !important; }
        }
        
        body {
          font-family: 'Arial', 'Helvetica', sans-serif;
          font-size: 9pt;
          line-height: 1.3;
          color: #000;
          background: white;
        }
        
        .report-header {
          text-align: center;
          margin-bottom: 16pt;
          border-bottom: 2px solid #000;
          padding-bottom: 12pt;
        }
        
        .agency-name {
          font-size: 11pt;
          font-weight: bold;
          margin: 0;
          text-transform: uppercase;
        }
        
        .agency-subtitle {
          font-size: 8pt;
          margin: 2pt 0;
          color: #333;
        }
        
        .report-title {
          font-size: 14pt;
          font-weight: bold;
          margin: 10pt 0 4pt 0;
          text-transform: uppercase;
        }
        
        .report-subtitle {
          font-size: 9pt;
          margin: 0;
          color: #555;
        }
        
        .report-meta {
          display: flex;
          justify-content: space-between;
          margin: 12pt 0;
          font-size: 8pt;
          padding: 6pt 8pt;
          background: #f5f5f5;
          border: 1px solid #ddd;
        }
        
        .meta-item {
          display: flex;
          gap: 4pt;
        }
        
        .meta-label {
          font-weight: bold;
        }
        
        .section-title {
          background: #2c3e50;
          color: white;
          padding: 4pt 8pt;
          font-weight: bold;
          font-size: 9pt;
          margin: 10pt 0 4pt 0;
          text-transform: uppercase;
        }
        
        table {
          width: 100%;
          border-collapse: collapse;
          margin: 4pt 0;
          font-size: 8pt;
        }
        
        th {
          background: #34495e;
          color: white;
          border: 1px solid #2c3e50;
          padding: 4pt 6pt;
          font-weight: bold;
          text-align: left;
          font-size: 8pt;
        }
        
        td {
          border: 1px solid #bdc3c7;
          padding: 3pt 6pt;
          vertical-align: top;
        }
        
        tr:nth-child(even) {
          background: #f9f9f9;
        }
        
        .summary-section {
          margin-top: 16pt;
          page-break-inside: avoid;
        }
        
        .report-footer {
          margin-top: 24pt;
          padding-top: 12pt;
          border-top: 1px solid #ddd;
          font-size: 7pt;
          color: #666;
          text-align: center;
        }
        
        .signature-section {
          margin-top: 32pt;
          display: flex;
          justify-content: space-between;
          page-break-inside: avoid;
        }
        
        .signature-block {
          width: 45%;
        }
        
        .signature-line {
          border-top: 1px solid #000;
          margin-top: 40pt;
          padding-top: 4pt;
          text-align: center;
          font-size: 9pt;
        }
        
        .signature-label {
          font-size: 7pt;
          color: #666;
          text-align: center;
        }
        
        .page-number {
          position: fixed;
          bottom: 0.3in;
          right: 0.6in;
          font-size: 8pt;
          color: #666;
        }
      </style>
    </head>
    <body>
      <div class="report-header">
        <p class="agency-name">Presidential Commission on Good Government</p>
        <p class="agency-subtitle">Human Resources Information System</p>
        <h1 class="report-title">${esc(title)}</h1>
        ${subtitle ? `<p class="report-subtitle">${esc(subtitle)}</p>` : ''}
      </div>
      
      <div class="report-meta">
        <div class="meta-item">
          <span class="meta-label">Report Generated:</span>
          <span>${currentDate} at ${currentTime}</span>
        </div>
        ${filters ? `
          <div class="meta-item">
            <span class="meta-label">Filters:</span>
            <span>${esc(filters)}</span>
          </div>
        ` : ''}
        <div class="meta-item">
          <span class="meta-label">Total Records:</span>
          <span>${data.length}</span>
        </div>
      </div>
      
      <div class="section-title">Report Data</div>
      <table>
        <thead>
          <tr>
            <th style="width: 40px; text-align: center;">#</th>
            ${columns.map(col => `<th>${esc(col.label)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${tableRows}
        </tbody>
      </table>
      
      ${summarySection}
      
      <div class="signature-section">
        <div class="signature-block">
          <div class="signature-line">Prepared by</div>
          <div class="signature-label">HR Staff / System User</div>
        </div>
        <div class="signature-block">
          <div class="signature-line">Reviewed by</div>
          <div class="signature-label">HR Manager / Authorized Officer</div>
        </div>
      </div>
      
      <div class="report-footer">
        <p>This is a system-generated report from PCGG HRIS</p>
        <p>Confidential - For Official Use Only</p>
      </div>
      
      <div class="page-number no-print">Page 1</div>
    </body>
    </html>
  `
}
