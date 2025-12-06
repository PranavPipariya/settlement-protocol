// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title MockOracle
 * @notice Simulates an adversarial oracle for testing
 * 
 * ADVERSARIAL BEHAVIORS SIMULATED:
 * 1. Report incorrect values (up to 30% deviation)
 * 2. Provide stale/outdated data
 * 3. Miss updates entirely
 * 4. Provide conflicting values
 */
contract MockOracle is Ownable {
    uint256 public currentPrice;
    uint256 public lastUpdateTime;
    bool public isStale;
    bool public isMissing;
    uint256 public deviationPercent; // 0-100

    event PriceUpdated(uint256 newPrice, uint256 timestamp);
    event OracleStateChanged(bool isStale, bool isMissing, uint256 deviation);

    constructor(uint256 initialPrice) Ownable(msg.sender) {
        currentPrice = initialPrice;
        lastUpdateTime = block.timestamp;
        isStale = false;
        isMissing = false;
        deviationPercent = 0;
    }

    /**
     * @notice Update the oracle price (simulates normal operation)
     */
    function updatePrice(uint256 newPrice) external onlyOwner {
        require(!isMissing, "Oracle is set to missing mode");
        
        currentPrice = newPrice;
        
        // Only update timestamp if not in stale mode
        if (!isStale) {
            lastUpdateTime = block.timestamp;
        }
        
        emit PriceUpdated(newPrice, lastUpdateTime);
    }

    /**
     * @notice Get the current price with optional deviation applied
     * @dev Applies adversarial deviation if set
     */
    function getPrice() external view returns (uint256) {
        if (isMissing) {
            return 0;
        }
        
        if (deviationPercent > 0) {
            // Apply random-ish deviation based on block hash
            uint256 deviation = (currentPrice * deviationPercent) / 100;
            // Use block hash to make it somewhat unpredictable
            if (uint256(blockhash(block.number - 1)) % 2 == 0) {
                return currentPrice + deviation;
            } else {
                return currentPrice > deviation ? currentPrice - deviation : 0;
            }
        }
        
        return currentPrice;
    }

    /**
     * @notice Get the raw price without deviation
     */
    function getRawPrice() external view returns (uint256) {
        return currentPrice;
    }

    /**
     * @notice Get last update timestamp
     */
    function getLastUpdateTime() external view returns (uint256) {
        if (isStale) {
            // Return old timestamp to simulate stale data
            return lastUpdateTime - 2 hours;
        }
        return lastUpdateTime;
    }

    // ============================================
    // ADVERSARIAL SIMULATION CONTROLS
    // ============================================

    /**
     * @notice Set oracle to stale mode (reports outdated timestamps)
     */
    function setStaleMode(bool _isStale) external onlyOwner {
        isStale = _isStale;
        emit OracleStateChanged(isStale, isMissing, deviationPercent);
    }

    /**
     * @notice Set oracle to missing mode (doesn't respond)
     */
    function setMissingMode(bool _isMissing) external onlyOwner {
        isMissing = _isMissing;
        emit OracleStateChanged(isStale, isMissing, deviationPercent);
    }

    /**
     * @notice Set deviation percentage (0-30% as per problem statement)
     */
    function setDeviation(uint256 _deviationPercent) external onlyOwner {
        require(_deviationPercent <= 30, "Max 30% deviation");
        deviationPercent = _deviationPercent;
        emit OracleStateChanged(isStale, isMissing, deviationPercent);
    }

    /**
     * @notice Reset oracle to normal operation
     */
    function resetToNormal() external onlyOwner {
        isStale = false;
        isMissing = false;
        deviationPercent = 0;
        lastUpdateTime = block.timestamp;
        emit OracleStateChanged(false, false, 0);
    }

    /**
     * @notice Force update timestamp (for testing)
     */
    function forceUpdateTimestamp() external onlyOwner {
        lastUpdateTime = block.timestamp;
    }
}
