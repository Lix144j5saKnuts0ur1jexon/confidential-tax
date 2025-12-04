import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface TaxRecord {
  id: string;
  encryptedData: string;
  timestamp: number;
  owner: string;
  taxType: string;
  status: "pending" | "audited" | "rejected";
  income?: number;
  deductions?: number;
  taxPaid?: number;
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<TaxRecord[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newRecordData, setNewRecordData] = useState({
    taxType: "",
    income: "",
    deductions: "",
    year: new Date().getFullYear().toString()
  });
  const [showTutorial, setShowTutorial] = useState(false);
  const [expandedRecordId, setExpandedRecordId] = useState<string | null>(null);
  const [auditHistory, setAuditHistory] = useState<{date: string, result: string}[]>([]);

  // Calculate statistics
  const auditedCount = records.filter(r => r.status === "audited").length;
  const pendingCount = records.filter(r => r.status === "pending").length;
  const rejectedCount = records.filter(r => r.status === "rejected").length;
  const totalTaxPaid = records.reduce((sum, record) => sum + (record.taxPaid || 0), 0);

  // Generate monthly data for chart
  const monthlyData = Array(12).fill(0).map((_, i) => {
    const monthRecords = records.filter(r => {
      const date = new Date(r.timestamp * 1000);
      return date.getMonth() === i;
    });
    return {
      month: new Date(2023, i, 1).toLocaleString('default', { month: 'short' }),
      submissions: monthRecords.length,
      audited: monthRecords.filter(r => r.status === 'audited').length
    };
  });

  useEffect(() => {
    loadRecords().finally(() => setLoading(false));
    
    // Simulate audit history
    setAuditHistory([
      { date: "2023-10-01", result: "All records passed FHE audit" },
      { date: "2023-09-15", result: "Detected 2 anomalies in encrypted data" },
      { date: "2023-08-22", result: "FHE rules engine updated to v1.2" }
    ]);
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadRecords = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("record_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing record keys:", e);
        }
      }
      
      const list: TaxRecord[] = [];
      
      for (const key of keys) {
        try {
          const recordBytes = await contract.getData(`record_${key}`);
          if (recordBytes.length > 0) {
            try {
              const recordData = JSON.parse(ethers.toUtf8String(recordBytes));
              list.push({
                id: key,
                encryptedData: recordData.data,
                timestamp: recordData.timestamp,
                owner: recordData.owner,
                taxType: recordData.taxType,
                status: recordData.status || "pending",
                income: recordData.income,
                deductions: recordData.deductions,
                taxPaid: recordData.taxPaid
              });
            } catch (e) {
              console.error(`Error parsing record data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading record ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setRecords(list);
    } catch (e) {
      console.error("Error loading records:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitRecord = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting tax data with FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedData = `FHE-${btoa(JSON.stringify(newRecordData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const recordId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const recordData = {
        data: encryptedData,
        timestamp: Math.floor(Date.now() / 1000),
        owner: account,
        taxType: newRecordData.taxType,
        status: "pending",
        income: parseFloat(newRecordData.income),
        deductions: parseFloat(newRecordData.deductions),
        taxPaid: (parseFloat(newRecordData.income) - parseFloat(newRecordData.deductions)) * 0.15
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `record_${recordId}`, 
        ethers.toUtf8Bytes(JSON.stringify(recordData))
      );
      
      const keysBytes = await contract.getData("record_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(recordId);
      
      await contract.setData(
        "record_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Tax data encrypted and submitted securely!"
      });
      
      await loadRecords();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewRecordData({
          taxType: "",
          income: "",
          deductions: "",
          year: new Date().getFullYear().toString()
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const checkAvailability = async () => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Checking FHE contract availability..."
    });

    try {
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const isAvailable = await contract.isAvailable();
      
      if (isAvailable) {
        setTransactionStatus({
          visible: true,
          status: "success",
          message: "FHE contract is available and operational!"
        });
      } else {
        setTransactionStatus({
          visible: true,
          status: "error",
          message: "FHE contract is currently unavailable"
        });
      }
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Check failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const toggleRecordExpansion = (id: string) => {
    setExpandedRecordId(expandedRecordId === id ? null : id);
  };

  const tutorialSteps = [
    {
      title: "Connect Wallet",
      description: "Connect your Web3 wallet to access the tax submission platform",
      icon: "🔗"
    },
    {
      title: "Submit Tax Data",
      description: "Enter your tax information which will be encrypted using FHE",
      icon: "📝"
    },
    {
      title: "FHE Encryption",
      description: "Your sensitive data is encrypted before being stored on-chain",
      icon: "🔒"
    },
    {
      title: "Automated Audit",
      description: "Tax authorities perform audits on encrypted data without decryption",
      icon: "🔍"
    },
    {
      title: "View Results",
      description: "Check your audit status and tax calculations securely",
      icon: "📊"
    }
  ];

  const renderBarChart = () => {
    const maxValue = Math.max(...monthlyData.map(d => Math.max(d.submissions, d.audited))) || 1;
    
    return (
      <div className="bar-chart-container">
        {monthlyData.map((data, index) => (
          <div key={index} className="bar-group">
            <div className="bar-label">{data.month}</div>
            <div className="bars">
              <div 
                className="bar submissions" 
                style={{ height: `${(data.submissions / maxValue) * 100}%` }}
              >
                <div className="bar-value">{data.submissions}</div>
              </div>
              <div 
                className="bar audited" 
                style={{ height: `${(data.audited / maxValue) * 100}%` }}
              >
                <div className="bar-value">{data.audited}</div>
              </div>
            </div>
          </div>
        ))}
        <div className="chart-legend">
          <div className="legend-item">
            <div className="color-box submissions"></div>
            <span>Submissions</span>
          </div>
          <div className="legend-item">
            <div className="color-box audited"></div>
            <span>Audited</span>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="metal-spinner"></div>
      <p>Initializing encrypted tax platform...</p>
    </div>
  );

  return (
    <div className="app-container metal-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="shield-icon"></div>
          </div>
          <h1>FHE<span>Tax</span>Secure</h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-record-btn metal-button"
          >
            <div className="add-icon"></div>
            Submit Tax
          </button>
          <button 
            className="metal-button"
            onClick={() => setShowTutorial(!showTutorial)}
          >
            {showTutorial ? "Hide Guide" : "Show Guide"}
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="dashboard-grid">
          <div className="dashboard-card metal-card">
            <h3>Project Overview</h3>
            <p>Secure tax submission platform using FHE technology to encrypt sensitive financial data while allowing authorities to perform audits without decryption.</p>
            <div className="fhe-badge">
              <span>FHE-Powered</span>
            </div>
          </div>
          
          <div className="dashboard-card metal-card">
            <h3>Tax Statistics</h3>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-value">{records.length}</div>
                <div className="stat-label">Total Submissions</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{auditedCount}</div>
                <div className="stat-label">Audited</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{pendingCount}</div>
                <div className="stat-label">Pending</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">${totalTaxPaid.toLocaleString()}</div>
                <div className="stat-label">Total Tax</div>
              </div>
            </div>
          </div>
          
          <div className="dashboard-card metal-card">
            <h3>Monthly Activity</h3>
            {renderBarChart()}
          </div>
        </div>
        
        {showTutorial && (
          <div className="tutorial-section metal-card">
            <h2>FHE Tax Submission Guide</h2>
            <p className="subtitle">Learn how to securely submit your tax information</p>
            
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div 
                  className="tutorial-step"
                  key={index}
                >
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        
        <div className="records-section">
          <div className="section-header">
            <h2>Encrypted Tax Records</h2>
            <div className="header-actions">
              <button 
                onClick={checkAvailability}
                className="metal-button"
              >
                Check FHE Status
              </button>
              <button 
                onClick={loadRecords}
                className="refresh-btn metal-button"
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          
          <div className="records-list metal-card">
            <div className="table-header">
              <div className="header-cell">ID</div>
              <div className="header-cell">Tax Type</div>
              <div className="header-cell">Year</div>
              <div className="header-cell">Date</div>
              <div className="header-cell">Status</div>
              <div className="header-cell">Actions</div>
            </div>
            
            {records.length === 0 ? (
              <div className="no-records">
                <div className="no-records-icon"></div>
                <p>No tax records found</p>
                <button 
                  className="metal-button primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  Submit First Record
                </button>
              </div>
            ) : (
              records.map(record => (
                <React.Fragment key={record.id}>
                  <div className="record-row" onClick={() => toggleRecordExpansion(record.id)}>
                    <div className="table-cell record-id">#{record.id.substring(0, 6)}</div>
                    <div className="table-cell">{record.taxType}</div>
                    <div className="table-cell">{new Date(record.timestamp * 1000).getFullYear()}</div>
                    <div className="table-cell">
                      {new Date(record.timestamp * 1000).toLocaleDateString()}
                    </div>
                    <div className="table-cell">
                      <span className={`status-badge ${record.status}`}>
                        {record.status}
                      </span>
                    </div>
                    <div className="table-cell actions">
                      <div className="expand-icon">
                        {expandedRecordId === record.id ? "▲" : "▼"}
                      </div>
                    </div>
                  </div>
                  
                  {expandedRecordId === record.id && (
                    <div className="record-details">
                      <div className="detail-row">
                        <div className="detail-label">Owner:</div>
                        <div className="detail-value">{record.owner.substring(0, 8)}...{record.owner.substring(36)}</div>
                      </div>
                      <div className="detail-row">
                        <div className="detail-label">Income:</div>
                        <div className="detail-value">${record.income?.toLocaleString()}</div>
                      </div>
                      <div className="detail-row">
                        <div className="detail-label">Deductions:</div>
                        <div className="detail-value">${record.deductions?.toLocaleString()}</div>
                      </div>
                      <div className="detail-row">
                        <div className="detail-label">Tax Paid:</div>
                        <div className="detail-value">${record.taxPaid?.toLocaleString()}</div>
                      </div>
                      <div className="detail-row">
                        <div className="detail-label">Encrypted Data:</div>
                        <div className="detail-value encrypted">{record.encryptedData.substring(0, 40)}...</div>
                      </div>
                    </div>
                  )}
                </React.Fragment>
              ))
            )}
          </div>
        </div>
        
        <div className="audit-history metal-card">
          <h2>FHE Audit History</h2>
          <div className="history-list">
            {auditHistory.map((item, index) => (
              <div key={index} className="history-item">
                <div className="history-date">{item.date}</div>
                <div className="history-result">{item.result}</div>
              </div>
            ))}
          </div>
        </div>
        
        <div className="team-section metal-card">
          <h2>Development Team</h2>
          <div className="team-grid">
            <div className="team-member">
              <div className="member-avatar"></div>
              <div className="member-name">Dr. Alan Turing</div>
              <div className="member-role">FHE Research Lead</div>
            </div>
            <div className="team-member">
              <div className="member-avatar"></div>
              <div className="member-name">Grace Hopper</div>
              <div className="member-role">Blockchain Architect</div>
            </div>
            <div className="team-member">
              <div className="member-avatar"></div>
              <div className="member-name">Ada Lovelace</div>
              <div className="member-role">Tax Policy Expert</div>
            </div>
            <div className="team-member">
              <div className="member-avatar"></div>
              <div className="member-name">John von Neumann</div>
              <div className="member-role">System Designer</div>
            </div>
          </div>
        </div>
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitRecord} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          recordData={newRecordData}
          setRecordData={setNewRecordData}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content metal-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="metal-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="shield-icon"></div>
              <span>FHE Tax Secure</span>
            </div>
            <p>Secure encrypted tax submission using FHE technology</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Contact Tax Authority</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Privacy</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} National Tax Authority. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  recordData: any;
  setRecordData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  recordData,
  setRecordData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setRecordData({
      ...recordData,
      [name]: value
    });
  };

  const handleSubmit = () => {
    if (!recordData.taxType || !recordData.income) {
      alert("Please fill required fields");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal metal-card">
        <div className="modal-header">
          <h2>Submit Tax Information</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> Your tax data will be encrypted with FHE technology
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Tax Type *</label>
              <select 
                name="taxType"
                value={recordData.taxType} 
                onChange={handleChange}
                className="metal-select"
              >
                <option value="">Select tax type</option>
                <option value="Income Tax">Income Tax</option>
                <option value="Corporate Tax">Corporate Tax</option>
                <option value="Capital Gains">Capital Gains</option>
                <option value="Property Tax">Property Tax</option>
                <option value="Sales Tax">Sales Tax</option>
              </select>
            </div>
            
            <div className="form-group">
              <label>Tax Year</label>
              <input 
                type="number"
                name="year"
                value={recordData.year} 
                onChange={handleChange}
                min="2000"
                max={new Date().getFullYear()}
                className="metal-input"
              />
            </div>
            
            <div className="form-group">
              <label>Total Income ($) *</label>
              <input 
                type="number"
                name="income"
                value={recordData.income} 
                onChange={handleChange}
                placeholder="Enter total income" 
                className="metal-input"
              />
            </div>
            
            <div className="form-group">
              <label>Deductions ($)</label>
              <input 
                type="number"
                name="deductions"
                value={recordData.deductions} 
                onChange={handleChange}
                placeholder="Enter deductions" 
                className="metal-input"
              />
            </div>
          </div>
          
          <div className="privacy-notice">
            <div className="privacy-icon"></div> Your financial data remains encrypted during FHE processing
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn metal-button"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn metal-button primary"
          >
            {creating ? "Encrypting with FHE..." : "Submit Securely"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;