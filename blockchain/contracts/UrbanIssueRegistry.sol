// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title UrbanIssueRegistry
 * @notice Registre décentralisé des signalements urbains d'une Smart City.
 *         - Les citoyens déclarent des problèmes (éclairage, voirie, déchets...).
 *         - Les agents municipaux affectent une équipe et font avancer le statut.
 *         - Chaque opération est horodatée, attribuée à une adresse et émise en événement,
 *           ce qui fournit un historique vérifiable de bout en bout.
 *
 * Cycle de vie : Reported -> Assigned -> InProgress -> Resolved -> Closed
 *                (réouverture possible : Resolved -> InProgress)
 *
 * IMPORTANT : aucune donnée personnelle ne doit être stockée ici. Le champ
 * `reportedBy` est un pseudonyme (ex. "Citizen01").
 */
contract UrbanIssueRegistry {
    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    enum Status {
        Reported,
        Assigned,
        InProgress,
        Resolved,
        Closed
    }

    enum Priority {
        Low,
        Medium,
        High,
        Critical
    }

    enum Action {
        Created,
        Imported,
        Assigned,
        StatusChanged,
        Comment
    }

    struct Issue {
        uint256 id; // identifiant technique unique (1, 2, 3...)
        string issueRef; // identifiant métier unique (ex. CITY-2026-001)
        string issueType; // StreetLight, Pothole, Waste...
        string location;
        string description;
        uint64 reportDate; // date du constat (timestamp Unix)
        Priority priority;
        string reportedBy; // pseudonyme du citoyen
        string assignedTo; // équipe d'intervention
        Status status;
        address reporter; // adresse ayant enregistré le signalement
        uint64 createdAt;
        uint64 updatedAt;
    }

    /// @dev Données d'entrée (création unitaire ou import Excel).
    struct IssueInput {
        string issueRef;
        string issueType;
        string location;
        string description;
        uint64 reportDate;
        Priority priority;
        string reportedBy;
        string assignedTo;
        Status status;
    }

    struct HistoryEntry {
        Action action;
        Status status; // statut après l'action
        string assignedTo; // équipe au moment de l'action
        string comment;
        address actor; // adresse blockchain de l'acteur
        uint64 timestamp;
    }

    // ---------------------------------------------------------------------
    // Stockage
    // ---------------------------------------------------------------------

    uint256 public constant MAX_BATCH = 50;
    uint256 public constant MAX_SHORT_LEN = 64;
    uint256 public constant MAX_TEXT_LEN = 500;

    address public owner;
    mapping(address => bool) public isMunicipality;

    uint256 public issueCount;
    mapping(uint256 => Issue) private _issues;
    mapping(uint256 => HistoryEntry[]) private _history;
    mapping(bytes32 => uint256) private _idByRef;

    // ---------------------------------------------------------------------
    // Événements
    // ---------------------------------------------------------------------

    event IssueCreated(
        uint256 indexed id,
        string issueRef,
        string issueType,
        Priority priority,
        address indexed reporter,
        uint64 timestamp
    );
    event IssueAssigned(uint256 indexed id, string team, string comment, address indexed actor, uint64 timestamp);
    event IssueStatusChanged(
        uint256 indexed id,
        Status oldStatus,
        Status newStatus,
        string comment,
        address indexed actor,
        uint64 timestamp
    );
    event CommentAdded(uint256 indexed id, string comment, address indexed actor, uint64 timestamp);
    event IssuesImported(uint256 firstId, uint256 count, address indexed actor);
    event MunicipalityUpdated(address indexed account, bool enabled);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    // ---------------------------------------------------------------------
    // Erreurs
    // ---------------------------------------------------------------------

    error NotOwner();
    error NotMunicipality(address account);
    error ZeroAddress();
    error IssueNotFound(uint256 id);
    error IssueRefNotFound(string issueRef);
    error DuplicateIssueRef(string issueRef);
    error EmptyField(string field);
    error FieldTooLong(string field, uint256 maxLength);
    error InvalidReportDate(uint64 reportDate);
    error InvalidStatusTransition(Status from, Status to);
    error AssignmentRequired();
    error AssignmentNotAllowed(Status current);
    error EmptyBatch();
    error BatchTooLarge(uint256 size, uint256 max);

    // ---------------------------------------------------------------------
    // Modificateurs
    // ---------------------------------------------------------------------

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyMunicipality() {
        if (!isMunicipality[msg.sender]) revert NotMunicipality(msg.sender);
        _;
    }

    modifier issueExists(uint256 id) {
        if (id == 0 || id > issueCount) revert IssueNotFound(id);
        _;
    }

    constructor() {
        owner = msg.sender;
        isMunicipality[msg.sender] = true;
        emit OwnershipTransferred(address(0), msg.sender);
        emit MunicipalityUpdated(msg.sender, true);
    }

    // ---------------------------------------------------------------------
    // Administration
    // ---------------------------------------------------------------------

    /// @notice Accorde ou retire le rôle d'agent municipal.
    function setMunicipality(address account, bool enabled) external onlyOwner {
        if (account == address(0)) revert ZeroAddress();
        isMunicipality[account] = enabled;
        emit MunicipalityUpdated(account, enabled);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    // ---------------------------------------------------------------------
    // Création
    // ---------------------------------------------------------------------

    /**
     * @notice Déclare un nouveau signalement (ouvert à tous).
     * @param issueRef Identifiant métier unique. Si vide, "ISSUE-<id>" est généré.
     * @return id Identifiant technique du signalement.
     */
    function reportIssue(
        string calldata issueRef,
        string calldata issueType,
        string calldata location,
        string calldata description,
        Priority priority,
        string calldata reportedBy
    ) external returns (uint256 id) {
        IssueInput memory input = IssueInput({
            issueRef: issueRef,
            issueType: issueType,
            location: location,
            description: description,
            reportDate: uint64(block.timestamp),
            priority: priority,
            reportedBy: reportedBy,
            assignedTo: "",
            status: Status.Reported
        });
        id = _createIssue(input, Action.Created);
    }

    /**
     * @notice Import en lot (fichier Excel/CSV) réservé à la municipalité.
     *         Le statut et l'équipe éventuellement présents dans le fichier sont repris.
     * @return firstId Identifiant du premier signalement créé.
     */
    function importIssues(IssueInput[] calldata inputs) external onlyMunicipality returns (uint256 firstId) {
        uint256 n = inputs.length;
        if (n == 0) revert EmptyBatch();
        if (n > MAX_BATCH) revert BatchTooLarge(n, MAX_BATCH);

        firstId = issueCount + 1;
        for (uint256 i = 0; i < n; i++) {
            _createIssue(inputs[i], Action.Imported);
        }
        emit IssuesImported(firstId, n, msg.sender);
    }

    // ---------------------------------------------------------------------
    // Gestion municipale
    // ---------------------------------------------------------------------

    /**
     * @notice Affecte (ou réaffecte) une équipe d'intervention.
     *         Reported -> Assigned ; en Assigned/InProgress, l'équipe est remplacée.
     */
    function assignTeam(
        uint256 id,
        string calldata team,
        string calldata comment
    ) external onlyMunicipality issueExists(id) {
        _requireText(team, "assignedTo", MAX_SHORT_LEN);
        _checkLength(comment, "comment", MAX_TEXT_LEN);

        Issue storage issue = _issues[id];
        Status current = issue.status;
        if (current != Status.Reported && current != Status.Assigned && current != Status.InProgress) {
            revert AssignmentNotAllowed(current);
        }

        issue.assignedTo = team;
        issue.updatedAt = uint64(block.timestamp);

        if (current == Status.Reported) {
            issue.status = Status.Assigned;
            emit IssueStatusChanged(id, current, Status.Assigned, comment, msg.sender, uint64(block.timestamp));
        }

        _pushHistory(id, Action.Assigned, comment);
        emit IssueAssigned(id, team, comment, msg.sender, uint64(block.timestamp));
    }

    /**
     * @notice Fait avancer le statut d'un signalement.
     *         Transitions autorisées : Assigned->InProgress, InProgress->Resolved,
     *         Resolved->Closed, Resolved->InProgress (réouverture).
     *         Reported->Assigned passe obligatoirement par assignTeam().
     */
    function updateStatus(
        uint256 id,
        Status newStatus,
        string calldata comment
    ) external onlyMunicipality issueExists(id) {
        _checkLength(comment, "comment", MAX_TEXT_LEN);

        Issue storage issue = _issues[id];
        Status current = issue.status;

        if (current == Status.Reported && newStatus == Status.Assigned) revert AssignmentRequired();

        bool isNextStep = uint8(newStatus) == uint8(current) + 1;
        bool isReopen = current == Status.Resolved && newStatus == Status.InProgress;
        if (!isNextStep && !isReopen) revert InvalidStatusTransition(current, newStatus);

        issue.status = newStatus;
        issue.updatedAt = uint64(block.timestamp);

        _pushHistory(id, Action.StatusChanged, comment);
        emit IssueStatusChanged(id, current, newStatus, comment, msg.sender, uint64(block.timestamp));
    }

    /// @notice Ajoute un commentaire d'intervention sans changer le statut.
    function addComment(uint256 id, string calldata comment) external onlyMunicipality issueExists(id) {
        _requireText(comment, "comment", MAX_TEXT_LEN);
        _issues[id].updatedAt = uint64(block.timestamp);
        _pushHistory(id, Action.Comment, comment);
        emit CommentAdded(id, comment, msg.sender, uint64(block.timestamp));
    }

    // ---------------------------------------------------------------------
    // Consultation publique
    // ---------------------------------------------------------------------

    function getIssue(uint256 id) external view issueExists(id) returns (Issue memory) {
        return _issues[id];
    }

    function getIssueByRef(string calldata issueRef) external view returns (Issue memory) {
        uint256 id = _idByRef[keccak256(bytes(issueRef))];
        if (id == 0) revert IssueRefNotFound(issueRef);
        return _issues[id];
    }

    function issueRefExists(string calldata issueRef) external view returns (bool) {
        return _idByRef[keccak256(bytes(issueRef))] != 0;
    }

    /// @notice Liste paginée des signalements (ids de offset+1 à offset+limit).
    function getIssues(uint256 offset, uint256 limit) external view returns (Issue[] memory page) {
        if (offset >= issueCount) return new Issue[](0);
        uint256 end = offset + limit;
        if (end > issueCount) end = issueCount;
        page = new Issue[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            page[i - offset] = _issues[i + 1];
        }
    }

    function getHistory(uint256 id) external view issueExists(id) returns (HistoryEntry[] memory) {
        return _history[id];
    }

    function getHistoryLength(uint256 id) external view issueExists(id) returns (uint256) {
        return _history[id].length;
    }

    // ---------------------------------------------------------------------
    // Interne
    // ---------------------------------------------------------------------

    function _createIssue(IssueInput memory input, Action action) internal returns (uint256 id) {
        _requireText(input.issueType, "issueType", MAX_SHORT_LEN);
        _requireText(input.location, "location", MAX_TEXT_LEN);
        _requireText(input.description, "description", MAX_TEXT_LEN);
        _requireText(input.reportedBy, "reportedBy", MAX_SHORT_LEN);
        _checkLength(input.issueRef, "issueRef", MAX_SHORT_LEN);
        _checkLength(input.assignedTo, "assignedTo", MAX_SHORT_LEN);

        if (input.reportDate == 0 || input.reportDate > block.timestamp + 1 days) {
            revert InvalidReportDate(input.reportDate);
        }
        // Un signalement importé au-delà de "Reported" doit avoir une équipe.
        if (input.status != Status.Reported && bytes(input.assignedTo).length == 0) {
            revert AssignmentRequired();
        }

        id = ++issueCount;

        string memory ref = bytes(input.issueRef).length == 0
            ? string.concat("ISSUE-", _toString(id))
            : input.issueRef;
        bytes32 refHash = keccak256(bytes(ref));
        if (_idByRef[refHash] != 0) revert DuplicateIssueRef(ref);
        _idByRef[refHash] = id;

        Issue storage issue = _issues[id];
        issue.id = id;
        issue.issueRef = ref;
        issue.issueType = input.issueType;
        issue.location = input.location;
        issue.description = input.description;
        issue.reportDate = input.reportDate;
        issue.priority = input.priority;
        issue.reportedBy = input.reportedBy;
        issue.assignedTo = input.assignedTo;
        issue.status = input.status;
        issue.reporter = msg.sender;
        issue.createdAt = uint64(block.timestamp);
        issue.updatedAt = uint64(block.timestamp);

        _pushHistory(id, action, action == Action.Imported ? "Imported from file" : "Issue reported");
        emit IssueCreated(id, ref, input.issueType, input.priority, msg.sender, uint64(block.timestamp));
    }

    function _pushHistory(uint256 id, Action action, string memory comment) internal {
        Issue storage issue = _issues[id];
        _history[id].push(
            HistoryEntry({
                action: action,
                status: issue.status,
                assignedTo: issue.assignedTo,
                comment: comment,
                actor: msg.sender,
                timestamp: uint64(block.timestamp)
            })
        );
    }

    function _requireText(string memory value, string memory field, uint256 maxLen) internal pure {
        if (bytes(value).length == 0) revert EmptyField(field);
        _checkLength(value, field, maxLen);
    }

    function _checkLength(string memory value, string memory field, uint256 maxLen) internal pure {
        if (bytes(value).length > maxLen) revert FieldTooLong(field, maxLen);
    }

    function _toString(uint256 value) internal pure returns (string memory) {
        if (value == 0) return "0";
        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits--;
            buffer[digits] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }
        return string(buffer);
    }
}
