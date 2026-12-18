package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

const (
	Reset  = "\033[0m"
	Red    = "\033[31m"
	Green  = "\033[32m"
	Yellow = "\033[33m"
	Blue   = "\033[34m"
	Purple = "\033[35m"
	Cyan   = "\033[36m"
	White  = "\033[37m"
)

func clearScreen() {
	cmd := exec.Command("cmd", "/c", "cls")
	cmd.Stdout = os.Stdout
	cmd.Run()
}

func printHeader() {
	fmt.Println(Cyan + "=================================================================" + Reset)
	fmt.Println("                 " + Purple + "SENTINEL CLI PROCESS MANAGER" + Reset)
	fmt.Println(Cyan + "=================================================================" + Reset)
}

type BotStatus struct {
	ID     string `json:"id"`
	Tag    string `json:"tag"`
	Guilds int    `json:"guilds"`
	Ping   int    `json:"ping"`
	Status string `json:"status"`
}

const apiURL = "http://127.0.0.1:4000"

func printHelp() {
	fmt.Println(Cyan + "\n=================== COMMANDES DISPONIBLES ===================" + Reset)
	fmt.Println(Yellow + "  add bot <token>" + Reset + " - Ajouter un nouveau bot en direct")
	fmt.Println(Yellow + "  clear     [1]  " + Reset + " - Nettoyer l'écran de la console")
	fmt.Println(Yellow + "  start     [2]  " + Reset + " - Démarrer le processus Node.js s'il est arrêté")
	fmt.Println(Yellow + "  stop      [3]  " + Reset + " - Arrêter le processus Node.js")
	fmt.Println(Yellow + "  status    [4]  " + Reset + " - Afficher l'état de tous les bots connectés")
	fmt.Println(Yellow + "  logs      [5]  " + Reset + " - Afficher les 20 dernières lignes des logs de PM2")
	fmt.Println(Yellow + "  pm2 stat  [6]  " + Reset + " - Affiche le statut pm2 (pm2 status)")
	fmt.Println(Yellow + "  pm2 <args>     " + Reset + " - Exécuter une commande PM2 (ex: pm2 restart all)")
	fmt.Println(Yellow + "  help      [9]  " + Reset + " - Afficher cette aide")
	fmt.Println(Yellow + "  exit      [0]  " + Reset + " - Quitter l'application")
	fmt.Println(Cyan + "=============================================================" + Reset)
}

func getBotPath() string {
	ex, _ := os.Executable()
	exPath := filepath.Dir(ex)
	botPath := filepath.Join(exPath, "..")
	if _, err := os.Stat(filepath.Join(botPath, "index.js")); os.IsNotExist(err) {
		botPath = ".."
	}
	return botPath
}

func startNode() {
	fmt.Println(Blue + "[*] Démarrage de pm2 (PID 2)..." + Reset)
	cmd := exec.Command("pm2", "start", "1")
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	err := cmd.Run()
	if err != nil {
		fmt.Printf(Red+"[!] Erreur lors du démarrage: %v\n"+Reset, err)
		return
	}
	fmt.Println(Green + "[+] Bot démarré avec succès via PM2." + Reset)
}

func stopNode() {
	fmt.Println(Blue + "[*] Arrêt de pm2 (PID 2)..." + Reset)
	cmd := exec.Command("pm2", "stop", "1")
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	err := cmd.Run()
	if err != nil {
		fmt.Printf(Red+"[!] Erreur lors de l'arrêt: %v\n"+Reset, err)
		return
	}
	fmt.Println(Yellow + "[+] Bot arrêté." + Reset)
}

func printStatus() {
	resp, err := http.Get(apiURL + "/status")
	if err != nil {
		fmt.Println(Red + "[!] Impossible de se connecter à l'API locale. Le bot est-il bien démarré via PM2 ?" + Reset)
		return
	}
	defer resp.Body.Close()

	var statusList []BotStatus
	if err := json.NewDecoder(resp.Body).Decode(&statusList); err != nil {
		fmt.Println(Red + "[!] Erreur lors de la lecture des données." + Reset)
		return
	}

	if len(statusList) == 0 {
		fmt.Println(Yellow + "Aucun bot n'est actuellement connecté." + Reset)
		return
	}

	fmt.Printf(Cyan+"\n%-25s | %-25s | %-8s | %-10s | %s\n"+Reset, "ID", "Tag (Nom)", "Serveurs", "Ping (ms)", "Statut")
	fmt.Println(Cyan + strings.Repeat("-", 90) + Reset)
	for _, bot := range statusList {
		statusColor := Green
		if bot.Status != "En ligne" {
			statusColor = Red
		}
		fmt.Printf("%-25s | %s%-25s%s | %-8d | %-10d | %s%s%s\n", bot.ID, Blue, bot.Tag, Reset, bot.Guilds, bot.Ping, statusColor, bot.Status, Reset)
	}
}

func addBot(token string) {
	fmt.Println(Blue + "[*] Tentative d'ajout du bot..." + Reset)
	payload, _ := json.Marshal(map[string]string{"token": token})

	resp, err := http.Post(apiURL+"/add-bot", "application/json", bytes.NewBuffer(payload))
	if err != nil {
		fmt.Println(Red + "[!] Erreur de connexion à l'API. Assurez-vous que le serveur Node est lancé." + Reset)
		return
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != 200 {
		fmt.Printf(Red+"[!] Erreur lors de l'ajout: %s\n"+Reset, string(body))
	} else {
		fmt.Println(Green + "[+] Bot ajouté, connecté avec succès et sauvegardé dans .env !" + Reset)
	}
}

func printLogs() {
	fmt.Println(Purple + "\n--- 20 Dernières Lignes de Logs (PM2) ---" + Reset)
	cmd := exec.Command("pm2", "logs", "1", "--nostream", "--lines", "20")
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	cmd.Run()
	fmt.Println(Purple + "-----------------------------------------" + Reset)
}

func runPM2(args []string) {
	fmt.Printf(Blue+"[*] Exécution de PM2: pm2 %s\n"+Reset, strings.Join(args, " "))
	cmd := exec.Command("pm2", args...)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	err := cmd.Run()
	if err != nil {
		fmt.Printf(Red+"[!] Erreur avec pm2: %v\n"+Reset, err)
	}
}

func main() {
	// Enable ANSI in Windows terminal
	clearScreen()

	printHeader()

	botPath := getBotPath()

	// Vérification de l'existence des fichiers critiques
	if _, err := os.Stat(filepath.Join(botPath, "index.js")); os.IsNotExist(err) {
		fmt.Println(Red + "[!] ERREUR: index.js introuvable dans le dossier parent." + Reset)
		return
	}
	if _, err := os.Stat(filepath.Join(botPath, ".env")); os.IsNotExist(err) {
		fmt.Println(Yellow + "[-] Avertissement: Fichier .env introuvable dans le dossier parent." + Reset)
	}

	fmt.Println(Yellow + "\nTapez 'help' ou '9' pour voir la liste des commandes." + Reset)

	scanner := bufio.NewScanner(os.Stdin)

	for {
		fmt.Print("\n" + Purple + "[Sentinel] > " + Reset)
		if !scanner.Scan() {
			break
		}

		input := strings.TrimSpace(scanner.Text())
		if input == "" {
			continue
		}

		parts := strings.Fields(input)
		command := strings.ToLower(parts[0])

		// Ne pas clear l'écran si c'est juste la commande exit
		if command != "exit" && command != "quit" && command != "0" {
			clearScreen()
			printHeader()
		}

		switch command {
		case "exit", "quit", "0":
			fmt.Println(Yellow + "Fermeture du manager... (Les bots continuent de tourner sous PM2)" + Reset)
			os.Exit(0)
		case "help", "9":
			printHelp()
		case "clear", "1":
			// Déjà clear par le bloc précédent
			fmt.Println(Green + "Console nettoyée." + Reset)
		case "start", "2":
			startNode()
		case "stop", "3":
			stopNode()
		case "status", "4":
			printStatus()
		case "logs", "5":
			printLogs()
		case "add":
			if len(parts) >= 3 && strings.ToLower(parts[1]) == "bot" {
				addBot(parts[2])
			} else {
				fmt.Println(Red + "[!] Usage: add bot <token>" + Reset)
			}
		case "pm2":
			if len(parts) > 1 {
				runPM2(parts[1:])
			} else {
				fmt.Println(Red + "[!] Usage: pm2 <commande> (ex: pm2 status)" + Reset)
			}
		case "6":
			runPM2([]string{"status"})
		default:
			fmt.Println(Red + "[!] Commande non reconnue. Tapez 'help' ou '9'." + Reset)
		}
	}
}
