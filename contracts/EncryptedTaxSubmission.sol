// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract EncryptedTaxSubmission is SepoliaConfig {
    struct EncryptedTaxForm {
        uint256 id;
        euint32 encryptedFormData;
        euint32 encryptedCategory;
        uint256 timestamp;
    }

    struct DecryptedTaxForm {
        string formData;
        string category;
        bool isDecrypted;
    }

    uint256 public formCount;
    mapping(uint256 => EncryptedTaxForm) public encryptedForms;
    mapping(uint256 => DecryptedTaxForm) public decryptedForms;

    mapping(string => euint32) private encryptedCategoryCounts;
    string[] private categoryList;

    mapping(uint256 => uint256) private decryptionRequests;

    event TaxFormSubmitted(uint256 indexed id, uint256 timestamp);
    event DecryptionRequested(uint256 indexed id);
    event TaxFormDecrypted(uint256 indexed id);

    modifier onlySubmitter(uint256 formId) {
        // Placeholder for access control
        _;
    }

    /// @notice Submit a new encrypted tax form
    function submitEncryptedTaxForm(
        euint32 encryptedFormData,
        euint32 encryptedCategory
    ) public {
        formCount += 1;
        uint256 newId = formCount;

        encryptedForms[newId] = EncryptedTaxForm({
            id: newId,
            encryptedFormData: encryptedFormData,
            encryptedCategory: encryptedCategory,
            timestamp: block.timestamp
        });

        decryptedForms[newId] = DecryptedTaxForm({
            formData: "",
            category: "",
            isDecrypted: false
        });

        emit TaxFormSubmitted(newId, block.timestamp);
    }

    /// @notice Request decryption of a specific tax form
    function requestTaxFormDecryption(uint256 formId) public onlySubmitter(formId) {
        EncryptedTaxForm storage form = encryptedForms[formId];
        require(!decryptedForms[formId].isDecrypted, "Already decrypted");

        bytes32 ;
        ciphertexts[0] = FHE.toBytes32(form.encryptedFormData);
        ciphertexts[1] = FHE.toBytes32(form.encryptedCategory);

        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptTaxForm.selector);
        decryptionRequests[reqId] = formId;

        emit DecryptionRequested(formId);
    }

    /// @notice Callback function to handle decrypted tax form
    function decryptTaxForm(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 formId = decryptionRequests[requestId];
        require(formId != 0, "Invalid request");

        DecryptedTaxForm storage dForm = decryptedForms[formId];
        require(!dForm.isDecrypted, "Already decrypted");

        FHE.checkSignatures(requestId, cleartexts, proof);

        string[] memory results = abi.decode(cleartexts, (string[]));
        dForm.formData = results[0];
        dForm.category = results[1];
        dForm.isDecrypted = true;

        if (!FHE.isInitialized(encryptedCategoryCounts[dForm.category])) {
            encryptedCategoryCounts[dForm.category] = FHE.asEuint32(0);
            categoryList.push(dForm.category);
        }
        encryptedCategoryCounts[dForm.category] = FHE.add(
            encryptedCategoryCounts[dForm.category],
            FHE.asEuint32(1)
        );

        emit TaxFormDecrypted(formId);
    }

    /// @notice View decrypted tax form
    function getDecryptedTaxForm(uint256 formId) public view returns (
        string memory formData,
        string memory category,
        bool isDecrypted
    ) {
        DecryptedTaxForm storage form = decryptedForms[formId];
        return (form.formData, form.category, form.isDecrypted);
    }

    /// @notice Get encrypted category count
    function getEncryptedCategoryCount(string memory category) public view returns (euint32) {
        return encryptedCategoryCounts[category];
    }

    /// @notice Request category count decryption
    function requestCategoryCountDecryption(string memory category) public {
        euint32 count = encryptedCategoryCounts[category];
        require(FHE.isInitialized(count), "Category not found");

        bytes32 ;
        ciphertexts[0] = FHE.toBytes32(count);

        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptCategoryCount.selector);
        decryptionRequests[reqId] = uint256(keccak256(abi.encodePacked(category)));
    }

    /// @notice Callback for decrypted category count
    function decryptCategoryCount(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 categoryHash = decryptionRequests[requestId];
        string memory category = getCategoryFromHash(categoryHash);

        FHE.checkSignatures(requestId, cleartexts, proof);

        uint32 count = abi.decode(cleartexts, (uint32));
        // Handle decrypted count
    }

    function bytes32ToUint(bytes32 b) private pure returns (uint256) {
        return uint256(b);
    }

    function getCategoryFromHash(uint256 hash) private view returns (string memory) {
        for (uint i = 0; i < categoryList.length; i++) {
            if (bytes32ToUint(keccak256(abi.encodePacked(categoryList[i]))) == hash) {
                return categoryList[i];
            }
        }
        revert("Category not found");
    }
}
