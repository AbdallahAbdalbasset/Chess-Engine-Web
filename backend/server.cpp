// Local web server for the chess game: serves the frontend folder and two API calls.
//   /api/state?moves=e2e4,e7e5             the position after these moves
//   /api/engine?moves=e2e4,e7e5&seconds=5  the same, after the engine has added its move
// The browser keeps the list of moves, so the server has nothing to remember between requests.
#include "../Game.h"
#include <arpa/inet.h>
#include <csignal>
#include <filesystem>
#include <fstream>
#include <poll.h>
#include <sys/socket.h>
#include <thread>
#include <unistd.h>

typedef pair<pair<int, int>, pair<int, int>> Move;

struct Position{
    Game game;
    Board board;
    Color turn = Color::WHITE;
    vector<Move> legal;
    vector<string> moves, san, boards, checks; // One entry per move, boards and checks also have the start position
    map<string, int> seen;                     // How many times each position was reached
    int quietMoves = 0;                        // Half moves since the last capture or pawn move
    string result, winner;

    Position(){
        game.initialBoard(board);
        board.prepareMoves();
        update();
    }

    shared_ptr<Piece> at(pair<int, int> square){ return board.board[square.first][square.second]; }

    // Castling is written as the king's move, like e1g1
    string name(Move move){
        string row = turn == Color::WHITE ? "1" : "8";
        if(move.second.first == KING_SIDE_CASLE) return "e" + row + "g" + row;
        if(move.second.first == QUEEN_SIDE_CASLE) return "e" + row + "c" + row;
        return game.moveName(move.first, move.second);
    }

    // Everything that depends on the current position
    void update(){
        legal = game.legalMoves(board, turn);
        for(int castle:{KING_SIDE_CASLE, QUEEN_SIDE_CASLE})
            if(Helper::isLegalMove(board, turn, {-1, -1}, {castle, -1})) legal.push_back({{-1, -1}, {castle, -1}});
        bool check = Helper::isCheck(board, turn);

        string pieces;
        int minor = 0, major = 0;
        for(int row = 7;row >= 0;row--)
            for(int col = 0;col < 8;col++){
                auto piece = at({col, row});
                if(!piece){ pieces += '.'; continue; }
                pieces += piece->color == Color::WHITE ? piece->name[0] : (char)tolower(piece->name[0]);
                if(piece->name == "N" || piece->name == "B") minor++;
                else if(piece->name != "K") major++;
            }
        boards.push_back(pieces);
        checks.push_back(check ? "true" : "false");

        string key = pieces + to_string(turn) + to_string(board.whiteKingSideCasle) + to_string(board.whiteQueenSideCasle)
                   + to_string(board.blackKingSideCasle) + to_string(board.blackQueenSideCasle);
        for(auto& move:legal)
            if(move.first.first != -1 && Helper::isEnPassant(board, move.first, move.second)) key += name(move);

        if(legal.empty()){
            result = check ? "checkmate" : "stalemate";
            if(check) winner = turn == Color::WHITE ? "b" : "w";
        }
        else if(major == 0 && minor <= 1) result = "insufficient material";
        else if(++seen[key] >= 3) result = "threefold repetition";
        else if(quietMoves >= 100) result = "50-move rule";
    }

    string notation(Move move){
        if(move.second.first == KING_SIDE_CASLE) return "O-O";
        if(move.second.first == QUEEN_SIDE_CASLE) return "O-O-O";
        string from = game.squareName(move.first), to = game.squareName(move.second), piece = at(move.first)->name;
        bool takes = at(move.second) || Helper::isEnPassant(board, move.first, move.second);
        if(piece == "P") return (takes ? from.substr(0, 1) + "x" : "") + to + (to[1] == '1' || to[1] == '8' ? "=Q" : "");

        // Tell apart two pieces of the same kind that can go to the same square
        bool other = false, sameFile = false, sameRank = false;
        for(auto& m:legal){
            if(m.first.first == -1 || m.second != move.second || m.first == move.first || at(m.first)->name != piece) continue;
            other = true;
            sameFile |= m.first.first == move.first.first;
            sameRank |= m.first.second == move.first.second;
        }
        if(other) piece += !sameFile ? from.substr(0, 1) : !sameRank ? from.substr(1) : from;
        return piece + (takes ? "x" : "") + to;
    }

    bool play(string text){
        if(result != "") return false;
        for(auto move:legal){
            if(name(move) != text) continue;
            bool castle = move.first.first == -1;
            string written = notation(move);
            quietMoves = !castle && (at(move.first)->name == "P" || at(move.second)) ? 0 : quietMoves + 1;
            Helper::playMove(board, turn, move.first, move.second, castle ? nullptr : at(move.first), nullptr, 100);
            turn = turn == Color::WHITE ? Color::BLACK : Color::WHITE;
            update();
            moves.push_back(text);
            san.push_back(written + (result == "checkmate" ? "#" : checks.back() == "true" ? "+" : ""));
            return true;
        }
        return false;
    }

    void playEngine(int seconds){
        auto best = Engine::getTimedMove(board, turn, seconds);
        if(!play(name({best.first, best.second.first}))) play(name(legal[0]));
    }

    string json(){
        auto list = [](vector<string>& items, string quote){
            string out;
            for(auto& item:items) out += (out == "" ? "" : ",") + quote + item + quote;
            return "[" + out + "]";
        };
        vector<string> names;
        if(result == "") for(auto& move:legal) names.push_back(name(move));
        return "{\"turn\":\"" + string(turn == Color::WHITE ? "w" : "b") + "\",\"legal\":" + list(names, "\"") + ",\"moves\":" + list(moves, "\"")
             + ",\"san\":" + list(san, "\"") + ",\"boards\":" + list(boards, "\"") + ",\"checks\":" + list(checks, "")
             + ",\"result\":\"" + result + "\",\"winner\":\"" + winner + "\"}";
    }
};

void respond(int client, string status, string type, const string& body){
    string out = "HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + to_string(body.size())
               + "\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n" + body;
    for(size_t sent = 0;sent < out.size();){
        ssize_t n = send(client, out.data() + sent, out.size() - sent, 0);
        if(n <= 0) return;
        sent += n;
    }
}

string parameter(const string& query, string key){
    stringstream parts(query);
    string part;
    while(getline(parts, part, '&')) if(part.rfind(key + "=", 0) == 0) return part.substr(key.size() + 1);
    return "";
}

void handle(int client, const filesystem::path& frontend){
    string request;
    char buffer[4096];
    while(request.find("\r\n\r\n") == string::npos){
        ssize_t n = recv(client, buffer, sizeof buffer, 0);
        if(n <= 0 || request.size() > 65536) return;
        request.append(buffer, n);
    }
    string method, target;
    stringstream(request)>>method>>target;
    if(method != "GET") return respond(client, "405 Method Not Allowed", "text/plain", "Only GET is supported");
    // Other websites open in the browser must not be able to use the engine
    if(request.find("Sec-Fetch-Site: cross-site") != string::npos && target.rfind("/api/", 0) == 0) return respond(client, "403 Forbidden", "text/plain", "Forbidden");

    string path = target.substr(0, target.find('?'));
    string query = path.size() < target.size() ? target.substr(path.size() + 1) : "";

    if(path == "/api/state" || path == "/api/engine"){
        auto error = [&](string text){ respond(client, "400 Bad Request", "application/json", "{\"error\":\"" + text + "\"}"); };
        Position position;
        stringstream moves(parameter(query, "moves"));
        string move;
        while(getline(moves, move, ',')) if(!position.play(move)) return error("Illegal move");

        if(path == "/api/engine"){
            string seconds = parameter(query, "seconds");
            if(seconds == "" || seconds.size() > 2 || seconds.find_first_not_of("0123456789") != string::npos || stoi(seconds) < 1 || stoi(seconds) > 60)
                return error("Seconds must be a whole number from 1 to 60");
            if(position.result != "") return error("The game is over");
            // Stop thinking when the browser goes away (new game, takeback, closed tab)
            thread([client]{
                char byte;
                while(1){
                    pollfd wait = {client, POLLIN, 0};
                    if(poll(&wait, 1, -1) > 0 && recv(client, &byte, 1, 0) <= 0) _exit(0);
                }
            }).detach();
            position.playEngine(stoi(seconds));
        }
        return respond(client, "200 OK", "application/json", position.json());
    }

    // Only plain file names inside the frontend folder
    if(path == "/") path = "/index.html";
    map<string, string> types = {{".html", "text/html; charset=utf-8"}, {".css", "text/css"}, {".js", "text/javascript"}, {".svg", "image/svg+xml"}};
    ifstream file(frontend / path.substr(1), ios::binary);
    string type = types[filesystem::path(path).extension().string()];
    if(path.find("..") != string::npos || path.rfind("//", 0) == 0 || type == "" || !file) return respond(client, "404 Not Found", "text/plain", "Not found");
    respond(client, "200 OK", type, string(istreambuf_iterator<char>(file), {}));
}

int main(int count, char** arguments){
    int port = count > 1 ? atoi(arguments[1]) : 8080;
    auto frontend = filesystem::weakly_canonical(filesystem::absolute(arguments[0])).parent_path().parent_path() / "frontend";
    if(!filesystem::exists(frontend / "index.html")){ cerr<<"Can't find "<<frontend<<endl; return 1; }

    signal(SIGCHLD, SIG_IGN);
    signal(SIGPIPE, SIG_IGN);
    int server = socket(AF_INET, SOCK_STREAM, 0), yes = 1;
    setsockopt(server, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof yes);
    sockaddr_in address = {};
    address.sin_family = AF_INET;
    address.sin_port = htons(port);
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK); // Only this computer can connect
    if(::bind(server, (sockaddr*)&address, sizeof address) || listen(server, 32)){
        cerr<<"Can't use port "<<port<<". Try another one, like: ./backend/server 8081"<<endl;
        return 1;
    }
    cout<<"Chess is running at http://localhost:"<<port<<"  (Ctrl+C to stop)"<<endl;

    // One process per request, because the engine keeps its settings in global variables
    while(1){
        int client = accept(server, nullptr, nullptr);
        if(client < 0) continue;
        if(fork() == 0){
            close(server);
            handle(client, frontend);
            _exit(0);
        }
        close(client);
    }
}
